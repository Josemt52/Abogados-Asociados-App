<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { PDFDocument } from 'pdf-lib';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import PrintPage from './PrintPage.vue';
import { loadPdf } from '@/utils/pdf';
import { parsePageRange } from '@/utils/pageRange';
import { blankPageEdits, defaultPrintSettings, paperDimensions, paperSizes, preparePrintCopy, type PageEdits } from '@/utils/printDocument';

const props = defineProps<{ file: Blob; filename: string }>();
const settings = reactive({ ...defaultPrintSettings });
const selection = ref<'all' | 'range'>('all');
const range = ref('');
const marginChoice = ref('0');
const edits = ref<Record<number, PageEdits>>({});
const empty = blankPageEdits();
const original = shallowRef<PDFDocumentProxy>();
const parsed = shallowRef<PDFDocument>();
const copy = shallowRef<{
    pdf: PDFDocumentProxy; url: string; pages: { source: number; ratio: number }[];
}>();
const frame = ref<HTMLIFrameElement | null>(null);
const frameReady = ref(false);
const updating = ref(true);
const failure = ref('');
const printHelp = ref(false);
const retry = ref(0);
let disposed = false;
let opening = false;
let hasInitialCopy = false;
const total = computed(() => original.value?.numPages || 0);
const chosen = computed(() => {
    if (!total.value) return { numbers: [], error: '' };
    try {
        return { numbers: selection.value === 'all' ? Array.from({ length: total.value }, (_, i) => i + 1)
            : parsePageRange(range.value, total.value), error: '' };
    } catch (error) {
        return { numbers: [], error: (error as Error).message };
    }
});
const marginError = computed(() => typeof settings.marginMm !== 'number' || !Number.isFinite(settings.marginMm)
    || settings.marginMm < 0 || settings.marginMm > 70 ? 'El margen debe estar entre 0 y 70 mm.' : '');
const validCopy = computed(() => !!copy.value && !updating.value && !failure.value && !chosen.value.error && !marginError.value);

async function openSource() {
    if (opening) return;
    opening = true;
    failure.value = '';
    updating.value = true;
    try {
        const bytes = new Uint8Array(await props.file.arrayBuffer());
        const source = await PDFDocument.load(bytes);
        const loaded = await loadPdf(bytes.slice());
        if (disposed) { await loaded.loadingTask.destroy(); return; }
        parsed.value = source;
        original.value = loaded;
    } catch {
        if (!disposed) { failure.value = 'No se pudo leer el PDF para preparar la impresión.'; updating.value = false; }
    } finally { opening = false; }
}
onMounted(openSource);

watch([original, chosen, settings, edits, retry], (_, __, onCleanup) => {
    const document = original.value;
    const source = parsed.value;
    if (!document || !source) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    onCleanup(() => { clearTimeout(timer); controller.abort(); });
    updating.value = true;
    failure.value = '';
    printHelp.value = false;
    const numbers = chosen.value.numbers;
    if (!numbers.length || marginError.value) { updating.value = false; return; }
    const options = { ...settings };
    const updates = edits.value;
    const useOriginal = selection.value === 'all' && Object.keys(updates).length === 0
        && options.paper === 'original' && options.orientation === 'original' && !options.marginMm && options.scale === 100 && !options.numbering;
    const prepare = async () => {
        let rendered: PDFDocumentProxy | undefined;
        const stale = () => disposed || controller.signal.aborted;
        try {
            const blob = useOriginal ? props.file :
                await preparePrintCopy(source, document, numbers, options, updates, controller.signal);
            if (stale()) return;
            rendered = useOriginal ? document : await loadPdf(new Uint8Array(await blob.arrayBuffer()), controller.signal);
            if (stale()) { if (rendered !== document) await rendered.loadingTask.destroy(); return; }
            const previous = copy.value;
            const sourcePages = source.getPages();
            const pages = numbers.map(number => {
                const [w, h] = paperDimensions(sourcePages[number - 1], options);
                return { source: number, ratio: w / h };
            });
            frameReady.value = false;
            copy.value = { pdf: rendered, url: URL.createObjectURL(blob), pages };
            hasInitialCopy = true;
            updating.value = false;
            await nextTick();
            if (previous) {
                URL.revokeObjectURL(previous.url);
                if (previous.pdf !== document && previous.pdf !== rendered) void previous.pdf.loadingTask.destroy();
            }
        } catch (error) {
            if (!stale()) { failure.value = (error as Error).message || 'No se pudo preparar la copia.'; updating.value = false; }
        }
    };
    timer = setTimeout(prepare, hasInitialCopy ? 180 : 0);
}, { deep: false, flush: 'sync' });

function updateEdits(number: number, value: PageEdits) {
    const updated = { ...edits.value };
    if (value.note || Object.keys(value.replacements).length) updated[number] = value;
    else delete updated[number];
    edits.value = updated;
}
function setMargin() {
    if (marginChoice.value !== 'custom') settings.marginMm = Number(marginChoice.value);
}
function print() {
    if (!validCopy.value || !frameReady.value) return;
    printHelp.value = true;
    try { frame.value?.contentWindow?.focus(); frame.value?.contentWindow?.print(); }
    catch { /* El enlace abre exactamente la misma copia si el visor bloquea la llamada. */ }
}
onBeforeUnmount(() => {
    disposed = true;
    if (copy.value) {
        URL.revokeObjectURL(copy.value.url);
        if (copy.value.pdf !== original.value) void copy.value.pdf.loadingTask.destroy();
    }
    void original.value?.loadingTask.destroy();
});
</script>

<template>
    <div class="print-workspace">
        <aside class="print-controls" aria-label="Opciones de impresión">
            <label>Páginas
                <select v-model="selection" aria-label="Páginas"><option value="all">Todas ({{ total }})</option><option value="range">Elegir páginas</option></select>
            </label>
            <label v-if="selection === 'range'">Rango de páginas
                <input v-model="range" placeholder="Ej. 2, 5, 10-12" :aria-invalid="!!chosen.error" />
            </label>
            <p v-if="chosen.error" role="alert">{{ chosen.error }}</p>
            <label>Tamaño de papel
                <select v-model="settings.paper"><option v-for="(label, key) in paperSizes" :key="key" :value="key">{{ label }}</option></select>
            </label>
            <label>Orientación
                <select v-model="settings.orientation"><option value="original">Del documento</option>
                    <option value="portrait">Vertical</option><option value="landscape">Horizontal</option></select>
            </label>
            <label>Margen adicional
                <select v-model="marginChoice" @change="setMargin"><option value="0">Sin margen adicional</option>
                    <option value="10">10 mm</option><option value="25">25 mm</option><option value="custom">Personalizado</option></select>
            </label>
            <label v-if="marginChoice === 'custom'">Margen por lado (mm)
                <input v-model.number="settings.marginMm" type="number" min="0" max="70" step="0.5" />
            </label>
            <p v-if="marginError" role="alert">{{ marginError }}</p>
            <label>Escala del contenido
                <select v-model.number="settings.scale"><option :value="100">Ajustar al espacio disponible</option>
                    <option v-for="size in [90, 75, 50]" :key="size" :value="size">{{ size }} %</option></select>
            </label>
            <label class="check-option"><input v-model="settings.numbering" type="checkbox" /> Numerar las páginas de la copia</label>
            <p v-if="failure" role="alert">{{ failure }}
                <button type="button" class="plain-button" @click="original ? retry++ : openSource()">Reintentar</button></p>
            <p aria-live="polite">{{ updating ? 'Preparando copia…' : validCopy ? `${chosen.numbers.length} ${chosen.numbers.length === 1 ? 'página' : 'páginas'} para imprimir` : '' }}</p>
            <a v-if="validCopy && copy" class="plain-button" :href="copy.url" :download="filename">Descargar PDF</a>
            <button type="button" class="plain-button task-button-primary" :disabled="!validCopy || !frameReady" @click="print">Imprimir copia</button>
            <p v-if="printHelp && copy && validCopy">Si el diálogo no se abrió, <a :href="copy.url" target="_blank" rel="noopener">abre el PDF preparado</a>.</p>
        </aside>
        <div class="print-preview" aria-label="Vista previa de impresión">
            <p class="print-instruction">Puedes corregir texto o añadir una nota desde «Editar página». Los cambios se aplican solo a esta copia.</p>
            <template v-if="copy && original">
                <PrintPage v-for="(page, index) in copy.pages" :key="page.source" :original="original" :document="copy.pdf"
                    :source-number="page.source" :output-number="index + 1" :aspect-ratio="page.ratio" :edits="edits[page.source] || empty"
                    @edit="updateEdits(page.source, $event)" />
            </template>
        </div>
        <iframe v-if="copy" :key="copy.url" ref="frame" :src="copy.url" title="Copia preparada para la impresora"
            class="print-target" tabindex="-1" aria-hidden="true" @load="frameReady = true" />
    </div>
</template>

<style scoped>
.print-workspace { display: grid; grid-template-columns: minmax(13rem, 17rem) minmax(0, 1fr); gap: 1.25rem; align-items: start; }
.print-controls { display: grid; gap: .7rem; }
.print-controls label { display: grid; gap: .2rem; margin: 0; font-size: 1rem; }
.print-controls .check-option { display: flex; align-items: center; gap: .4rem; }
.print-controls :is(input:not([type=checkbox]),select) { display: block; width: 100%; border: 1px solid #777; border-radius: 3px; padding: .4rem; font-size: 1rem; font-weight: normal; background: white; }
.print-controls p, .print-instruction { margin: 0; font-size: 1rem; }
.print-controls a:not(.plain-button) { text-decoration: underline; }
.print-preview { height: 70vh; overflow-y: auto; background: #e8eaec; border: 1px solid #aaa; padding: 1rem; }
.print-instruction { margin-bottom: .8rem; }
.print-target { position: absolute; width: 1px; height: 1px; overflow: hidden; opacity: 0; pointer-events: none; }
@media (max-width: 720px) { .print-workspace { grid-template-columns: 1fr; } .print-preview { height: 60vh; } }
</style>
