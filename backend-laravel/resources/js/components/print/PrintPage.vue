<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { editableFragments, type PageEdits } from '@/utils/printDocument';

const props = defineProps<{
    original: PDFDocumentProxy; document: PDFDocumentProxy; sourceNumber: number; outputNumber: number;
    aspectRatio: number; edits: PageEdits;
}>();
const emit = defineEmits<{ edit: [edits: PageEdits] }>();
const host = ref<HTMLElement | null>(null);
const visible = ref(false);
const editing = ref(false);
const fragments = ref<{index: number; text: string}[] | null>(null);
const selected = ref('');
const replacement = ref('');
const note = ref('');
const fragmentError = ref('');
const renderError = ref('');
const attempt = ref(0);
let observer: IntersectionObserver | undefined;
let disposed = false;

onMounted(() => {
    if (!host.value || typeof IntersectionObserver === 'undefined') { visible.value = true; return; }
    observer = new IntersectionObserver(([entry]) => { visible.value = entry.isIntersecting; }, { rootMargin: '450px' });
    observer.observe(host.value);
});
onBeforeUnmount(() => { disposed = true; observer?.disconnect(); });

watch([visible, () => props.document, () => props.outputNumber, attempt], async ([active], _, onCleanup) => {
    let stale = false;
    let task: RenderTask | undefined;
    const canvas = document.createElement('canvas');
    onCleanup(() => {
        stale = true;
        task?.cancel();
        canvas.remove();
        canvas.width = canvas.height = 0;
    });
    renderError.value = '';
    if (!active) return;
    try {
        const page = await props.document.getPage(props.outputNumber);
        if (stale) return;
        const natural = page.getViewport({ scale: 1 });
        const targetWidth = Math.min(1500, (host.value?.clientWidth || 720) * (window.devicePixelRatio || 1));
        const viewport = page.getViewport({ scale: Math.min(targetWidth / natural.width, 2300 / Math.max(natural.width, natural.height)) });
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        task = page.render({ canvas, viewport });
        await task.promise;
        if (!stale) host.value?.replaceChildren(canvas);
    } catch {
        if (!stale) renderError.value = 'No se pudo mostrar esta página.';
    }
}, { flush: 'post' });

async function toggleEditor() {
    editing.value = !editing.value;
    if (!editing.value) return;
    selected.value = '';
    replacement.value = '';
    note.value = props.edits.note;
    if (fragments.value || disposed) return;
    fragmentError.value = '';
    try {
        const result = await editableFragments(await props.original.getPage(props.sourceNumber));
        if (!disposed) fragments.value = result;
    } catch { if (!disposed) fragmentError.value = 'No se pudo leer el texto. Puedes añadir una nota.'; }
}
function selectFragment() {
    const index = Number(selected.value);
    replacement.value = props.edits.replacements[index] ?? fragments.value?.find(f => f.index === index)?.text ?? '';
}
function applyEdit() {
    const replacements = { ...props.edits.replacements };
    if (selected.value !== '') {
        const index = Number(selected.value);
        if (replacement.value === fragments.value?.find(f => f.index === index)?.text) delete replacements[index];
        else replacements[index] = replacement.value;
    }
    emit('edit', { replacements, note: note.value.trim() });
    selected.value = '';
    replacement.value = '';
    editing.value = false;
}
</script>

<template>
    <section class="print-sheet" :aria-label="`Página original ${sourceNumber}`">
        <div class="sheet-toolbar">
            <strong>Página {{ sourceNumber }}</strong>
            <span v-if="edits.note || Object.keys(edits.replacements).length">Editada</span>
            <button type="button" class="plain-button" :aria-expanded="editing" @click="toggleEditor">
                {{ editing ? 'Cerrar edición' : 'Editar página' }}
            </button>
        </div>
        <div v-if="editing" class="sheet-editor">
            <label v-if="fragments?.length">Texto que deseas corregir
                <select v-model="selected" @change="selectFragment">
                    <option value="">Elegir fragmento…</option>
                    <option v-for="fragment in fragments" :key="fragment.index" :value="String(fragment.index)">
                        {{ fragment.text }}
                    </option>
                </select>
            </label>
            <p v-else role="status">{{ fragmentError || (fragments ? 'Esta página es una imagen. Puedes añadir una nota al pie.' : 'Leyendo el texto de la página…') }}</p>
            <label v-if="selected !== ''">Texto de reemplazo
                <input v-model="replacement" maxlength="500" />
                <small>Se ajusta al espacio del fragmento sobre fondo blanco. Déjalo vacío para quitarlo.</small>
            </label>
            <label>Nota al pie de esta página
                <textarea v-model="note" rows="2" maxlength="400" placeholder="Escribe una nota para esta copia" />
            </label>
            <div class="sheet-actions">
                <button type="button" class="plain-button" @click="applyEdit">Aplicar a esta copia</button>
                <button v-if="edits.note || Object.keys(edits.replacements).length" type="button" class="plain-button"
                    @click="emit('edit', { note: '', replacements: {} }); editing = false; selected = ''">Restaurar página</button>
            </div>
        </div>
        <div ref="host" class="sheet-paper" :style="{ aspectRatio }" role="img" :aria-label="`Vista previa de la página ${sourceNumber}`"></div>
        <p v-if="renderError" role="alert">{{ renderError }} <button type="button" class="plain-button" @click="attempt++">Reintentar</button></p>
    </section>
</template>

<style scoped>
.print-sheet { width: min(100%, 850px); margin: 0 auto 1.5rem; }
.sheet-toolbar, .sheet-actions { display: flex; align-items: center; gap: .6rem; flex-wrap: wrap; }
.sheet-toolbar { margin-bottom: .4rem; }
.sheet-toolbar button { margin-left: auto; }
.sheet-toolbar span, small { font-size: .875rem; }
.sheet-paper { background: white; box-shadow: 0 1px 5px #0003; }
.sheet-paper :deep(canvas) { display: block; width: 100%; height: 100%; }
.sheet-editor { display: grid; gap: .65rem; border: 1px solid #aaa; background: #fff; padding: .85rem; margin-bottom: .6rem; }
.sheet-editor label { display: grid; gap: .25rem; margin: 0; font-size: 1rem; }
.sheet-editor :is(input, textarea, select) { min-width: 0; width: 100%; border: 1px solid #777; border-radius: 3px; padding: .35rem; font-weight: normal; }
.sheet-editor small { font-weight: normal; }
</style>
