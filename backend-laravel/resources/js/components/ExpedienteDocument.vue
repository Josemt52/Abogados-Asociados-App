<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { expedientesAPI, type Expediente } from '@/api';
import Modal from '@/components/UI/Modal.vue';
import { getApiErrorMessage } from '@/utils/apiError';
import { isValidPdfBlob, pdfFilename } from '@/utils/pdf';

const props = withDefaults(defineProps<{
  expediente: Expediente;
  mode?: 'view' | 'print';
  source?: () => Promise<Blob>;
  title?: string;
  filename?: string;
}>(), { mode: 'view' });
const PrintWorkspace = defineAsyncComponent(() => import('./print/PrintWorkspace.vue'));
const emit = defineEmits<{ close: [] }>();
const busy = ref(true);
const error = ref('');
const pdfUrl = ref('');
const originalUrl = ref('');
const file = shallowRef<Blob>();
const preparingPrint = ref(props.mode === 'print');
const ready = ref(false);
const filename = computed(() => props.filename ?? pdfFilename(props.expediente.nombre_archivo, `expediente_${props.expediente.numero}`));
let disposed = false;

const load = async () => {
  if (pdfUrl.value) URL.revokeObjectURL(pdfUrl.value);
  if (originalUrl.value) URL.revokeObjectURL(originalUrl.value);
  pdfUrl.value = '';
  originalUrl.value = '';
  ready.value = false;
  file.value = undefined;
  busy.value = true;
  error.value = '';
  try {
    const pdf = await (props.source ? props.source() : expedientesAPI.generatePdf(props.expediente.id));
    if (disposed) return;
    if (!(await isValidPdfBlob(pdf))) throw new Error('El documento no se pudo preparar para imprimir.');
    if (disposed) return;
    file.value = pdf;
    if (!preparingPrint.value) pdfUrl.value = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }));
  } catch (cause) {
    const message = await getApiErrorMessage(cause, 'No se pudo preparar el documento. Intente nuevamente.');
    if (!disposed) error.value = message;
    if (!disposed && !props.source && props.expediente.archivo) {
      try {
        const original = await expedientesAPI.downloadFile(props.expediente.id);
        if (!disposed) originalUrl.value = URL.createObjectURL(original);
      } catch { /* El error de preparación se conserva si tampoco se puede descargar el original. */ }
    }
  } finally { if (!disposed) busy.value = false; }
};

onMounted(load);
onBeforeUnmount(() => {
  disposed = true;
  if (pdfUrl.value) URL.revokeObjectURL(pdfUrl.value);
  if (originalUrl.value) URL.revokeObjectURL(originalUrl.value);
});
</script>

<template>
  <Modal open :title="title ?? `${preparingPrint ? 'Imprimir' : 'Ver'} expediente ${expediente.numero}`" size="full" @close="emit('close')">
    <div class="simple-dialog">
      <p v-if="busy" role="status">Preparando documento…</p>
      <PrintWorkspace v-else-if="preparingPrint && file" :file="file" :filename="filename" />
      <template v-else-if="pdfUrl">
        <div class="document-toolbar">
          <button type="button" class="task-button task-button-primary" :disabled="!ready" @click="preparingPrint = true">Preparar impresión</button>
          <a :href="pdfUrl" target="_blank" rel="noopener" class="plain-button">Abrir PDF</a>
          <a :href="pdfUrl" :download="filename" class="plain-button">Descargar PDF</a>
        </div>
        <p>La copia de impresión incluye la cabecera del estudio en cada página.</p>
        <iframe :src="pdfUrl" :title="title ?? 'Documento del expediente'" class="document-frame" @load="ready = true" />
      </template>
      <div v-else>
        <p role="alert" class="plain-notice">{{ error }}</p>
        <a v-if="originalUrl" :href="originalUrl" :download="expediente.nombre_archivo || 'documento'" class="plain-button">
          Descargar documento original
        </a>
        <button type="button" class="plain-button" @click="load">Intentar nuevamente</button>
      </div>
    </div>
  </Modal>
</template>
