<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import type { Editor } from '@tiptap/core';
import type { Transaction } from '@tiptap/pm/state';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import Modal from '@/components/UI/Modal.vue';
import { convertWord, newImportId, uploadPage, type ResolutionScope } from '@/api/resolutionImports';
import { getApiErrorMessage } from '@/utils/apiError';
import { parsePageRange } from '@/utils/pageRange';
import { loadPdf } from '@/utils/pdf';
import { renderPageImage } from './renderPageImage';
import type { DocumentPageAttrs } from './documentPage';

const props = defineProps<{ editor: Editor; scope: ResolutionScope; disabled: boolean }>();
const emit = defineEmits<{ importing: [active: boolean] }>();
const fileInput = ref<HTMLInputElement | null>(null);
const stage = ref<'idle' | 'opening' | 'selecting' | 'inserting' | 'adjusting' | 'failed'>('idle');
const fileName = ref('');
const error = ref('');
const pdf = shallowRef<PDFDocumentProxy | null>(null);
const range = ref('');
const thumbBatch = ref(0);
const thumbnails = ref<Record<number, string>>({});
const thumbnailBatchSize = 8;
const queue = ref<number[]>([]);
const inserted = ref(0);
let operation: AbortController | null = null;
let importId = '';
let anchor = 0;
let lastAssetId = '';
const total = computed(() => pdf.value?.numPages ?? 0);
const selection = computed(() => {
    try { return { pages: parsePageRange(range.value, total.value).sort((a, b) => a - b), error: '' }; }
    catch (cause) { return { pages: [], error: cause instanceof Error ? cause.message : 'Rango inválido.' }; }
});
const thumbnailPages = computed(() => {
    const first = thumbBatch.value * thumbnailBatchSize + 1;
    return Array.from({ length: Math.max(0, Math.min(thumbnailBatchSize, total.value - first + 1)) }, (_, index) => first + index);
});
const modalOpen = computed(() => ['opening', 'selecting', 'failed'].includes(stage.value));
const togglePage = (page: number) => {
    const pages = new Set(selection.value.pages);
    if (pages.has(page)) pages.delete(page);
    else pages.add(page);
    range.value = [...pages].sort((a, b) => a - b).join(',');
};
watch([pdf, thumbBatch, stage], async (_, __, onCleanup) => {
    thumbnails.value = {};
    if (!pdf.value || stage.value !== 'selecting') return;
    const document = pdf.value;
    const task = new AbortController();
    const urls: string[] = [];
    onCleanup(() => { task.abort(); urls.forEach(url => URL.revokeObjectURL(url)); });
    for (const page of thumbnailPages.value) {
        try {
            const blob = await renderPageImage(document, page, true, task.signal);
            if (task.signal.aborted) return;
            const url = URL.createObjectURL(blob);
            urls.push(url);
            thumbnails.value[page] = url;
        } catch {
            if (task.signal.aborted) return;
            // The page remains selectable by number if a thumbnail cannot be rendered.
        }
    }
});

const mapAnchor = ({ transaction }: { transaction: Transaction }) => {
    anchor = transaction.mapping.map(anchor, 1);
};
const close = () => {
    operation?.abort();
    operation = null;
    props.editor.off('transaction', mapAnchor);
    if (pdf.value) void pdf.value.loadingTask.destroy().catch(() => {});
    pdf.value = null;
    stage.value = 'idle';
    error.value = '';
    queue.value = [];
    inserted.value = 0;
    emit('importing', false);
};
onBeforeUnmount(close);
const pick = () => {
    if (props.disabled || stage.value !== 'idle') return;
    anchor = props.editor.state.selection.from;
    fileInput.value?.click();
};
const open = async (event: Event) => {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || props.disabled || stage.value !== 'idle') return;
    const task = new AbortController();
    operation = task;
    stage.value = 'opening';
    emit('importing', true);
    props.editor.on('transaction', mapAnchor);
    fileName.value = file.name;
    lastAssetId = '';
    thumbBatch.value = 0;
    try {
        if (!/\.(?:pdf|docx?)$/i.test(file.name)) throw new Error('Elige un archivo PDF, DOCX o DOC.');
        if (!file.size || file.size > 10 * 1024 * 1024) throw new Error('El documento debe contener datos y pesar hasta 10 MiB.');
        const source = /\.pdf$/i.test(file.name) ? file : await convertWord(props.scope, file, task.signal);
        const document = await loadPdf(new Uint8Array(await source.arrayBuffer()), task.signal);
        if (task.signal.aborted) { void document.loadingTask.destroy(); return; }
        pdf.value = document;
        importId = newImportId();
        range.value = '';
        stage.value = 'selecting';
    } catch (cause) {
        if (task.signal.aborted) return;
        const pdfError = cause instanceof Error ? cause.name : '';
        const message = pdfError === 'PasswordException' ? 'El PDF está protegido. Selecciona una copia sin contraseña.'
            : pdfError === 'InvalidPDFException' ? 'El PDF está dañado o no tiene un formato válido.'
            : await getApiErrorMessage(cause, 'No se pudo abrir o convertir el documento.');
        if (!task.signal.aborted) { error.value = message; stage.value = 'failed'; }
    }
};

function lastImage() {
    let match: { pos: number; attrs: DocumentPageAttrs } | null = null;
    if (!lastAssetId) return match;
    props.editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'documentPage' && node.attrs.assetId === lastAssetId) {
            match = { pos, attrs: node.attrs as DocumentPageAttrs };
        }
    });
    return match as { pos: number; attrs: DocumentPageAttrs } | null;
}

async function insert(mode: 'one' | 'same' | 'all') {
    const document = pdf.value;
    const task = operation;
    if (!document || !task || props.disabled || !['selecting', 'adjusting'].includes(stage.value)) return;
    if (stage.value === 'selecting') {
        if (!selection.value.pages.length) return;
        queue.value = [...selection.value.pages];
    }
    const previous = lastImage();
    const width = mode === 'same' && previous ? previous.attrs.width : 100;
    const align = mode === 'same' && previous ? previous.attrs.align : 'center';
    stage.value = 'inserting';
    error.value = '';
    try {
        while (inserted.value < queue.value.length) {
            const page = queue.value[inserted.value];
            const blob = await renderPageImage(document, page, false, task.signal);
            const image = await uploadPage(props.scope, blob, fileName.value, page, importId, task.signal);
            task.signal.throwIfAborted();
            const attrs: DocumentPageAttrs = {
                src: image.url, assetId: image.id, pageNumber: page, sourceDocument: image.sourceDocument, width, align,
            };
            const prior = lastImage();
            const at = prior ? prior.pos + 1 : anchor;
            if (!props.editor.commands.insertContentAt(at, { type: 'documentPage', attrs })) {
                throw new Error('No se pudo insertar la página en la posición del cursor.');
            }
            lastAssetId = image.id;
            const added = lastImage();
            if (!added) throw new Error('No se encontró la página insertada.');
            anchor = added.pos + 1;
            inserted.value++;
            if (mode === 'one') {
                props.editor.chain().setNodeSelection(added.pos).scrollIntoView().run();
                stage.value = 'adjusting';
                return;
            }
        }
        close();
    } catch (cause) {
        if (task.signal.aborted) return;
        const message = await getApiErrorMessage(cause, 'No se pudo insertar la página. Puedes volver a intentarlo.');
        if (!task.signal.aborted) { error.value = message; stage.value = 'adjusting'; }
    }
}
</script>

<template>
    <div class="flex flex-wrap items-center gap-2">
        <input ref="fileInput" type="file" class="hidden" accept=".pdf,.doc,.docx" @change="open" />
        <button v-if="stage === 'idle'" type="button" class="plain-button" :disabled="disabled" @click="pick">Importar documento</button>
        <template v-if="stage === 'adjusting' || stage === 'inserting'">
            <span role="status" class="text-sm">
                {{ stage === 'inserting' ? 'Insertando página ' + queue[inserted] + '…' : inserted + ' de ' + queue.length + ' insertadas' }}
            </span>
            <span v-if="error" role="alert" class="text-sm text-red-800">{{ error }}</span>
            <template v-if="stage === 'adjusting' && inserted < queue.length">
                <button type="button" class="plain-button" @click="insert('one')">{{ error ? 'Reintentar página' : 'Siguiente página' }}</button>
                <button v-if="inserted" type="button" class="plain-button" @click="insert('same')">Aplicar este tamaño a las restantes</button>
                <button type="button" class="plain-button" @click="insert('all')">Insertar todas sin ajustar</button>
            </template>
            <button type="button" class="plain-button" @click="close">{{ stage === 'adjusting' && inserted === queue.length ? 'Terminar ajuste' : 'Cancelar importación' }}</button>
        </template>
        <Modal :open="modalOpen" title="Importar documento" size="xl" @close="close">
            <p class="break-words font-bold">{{ fileName }}</p>
            <p v-if="stage === 'opening'" role="status">Procesando documento…</p>
            <p v-else-if="stage === 'failed'" role="alert" class="text-red-800">{{ error }}</p>
            <template v-if="stage === 'selecting'">
                <p>Este documento tiene {{ total }} {{ total === 1 ? 'página' : 'páginas' }}.</p>
                <div class="my-3 flex flex-wrap items-end gap-3">
                    <label class="flex flex-col gap-1 text-sm font-bold">Páginas para insertar
                        <input v-model="range" type="text" placeholder="2, 5, 10-12" class="rounded border border-gray-400 px-3 py-2" />
                    </label>
                    <button type="button" class="plain-button" @click="range = total === 1 ? '1' : '1-' + total">Todas las páginas</button>
                </div>
                <p v-if="range && selection.error" role="alert" class="text-sm text-red-800">{{ selection.error }}</p>
                <div class="my-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <button v-for="page in thumbnailPages" :key="page" type="button" :aria-label="'Página ' + page"
                        :aria-pressed="selection.pages.includes(page)" @click="togglePage(page)"
                        class="rounded border-2 p-2" :class="selection.pages.includes(page) ? 'border-blue-700 bg-blue-50' : 'border-gray-300'">
                        <div class="grid h-24 place-items-center bg-gray-100">
                            <img v-if="thumbnails[page]" :src="thumbnails[page]" alt="" class="max-h-24 max-w-full" />
                        </div>
                        Página {{ page }}
                    </button>
                </div>
                <div v-if="total > thumbnailBatchSize" class="mb-4 flex gap-2">
                    <button type="button" class="plain-button" :disabled="!thumbBatch" @click="thumbBatch--">Miniaturas anteriores</button>
                    <button type="button" class="plain-button" :disabled="(thumbBatch + 1) * thumbnailBatchSize >= total" @click="thumbBatch++">Más miniaturas</button>
                </div>
                <p aria-live="polite">{{ selection.pages.length }} páginas seleccionadas</p>
                <div class="mt-3 flex flex-wrap gap-2">
                    <button type="button" class="brand-button" :disabled="!selection.pages.length" @click="insert('one')">Insertar y ajustar una a una</button>
                    <button type="button" class="plain-button" :disabled="!selection.pages.length" @click="insert('all')">Insertar todas sin ajustar</button>
                </div>
            </template>
        </Modal>
    </div>
</template>
