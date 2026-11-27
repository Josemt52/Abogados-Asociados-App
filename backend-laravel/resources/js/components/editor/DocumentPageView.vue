<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3';
import { fetchPageImage } from '@/api/resolutionImports';
import type { DocumentPageAttrs, ImageAlignment } from './documentPage';

const props = defineProps(nodeViewProps);
const attrs = computed(() => props.node.attrs as DocumentPageAttrs);
const source = ref('');
const failed = ref(false);
const retryKey = ref(0);
const container = ref<HTMLElement | null>(null);
const frame = ref<HTMLElement | null>(null);
const draggingWidth = ref<number | null>(null);
const currentWidth = computed(() => draggingWidth.value ?? attrs.value.width);
const alignmentLabels = { left: 'Izquierda', center: 'Centro', right: 'Derecha' } as const;
const corners = ['nw', 'ne', 'sw', 'se'] as const;
let drag: { id: number; x: number; y: number; width: number; ratio: number; parent: number; dx: number; dy: number } | null = null;

watch([() => attrs.value.src, retryKey], async ([src], _, onCleanup) => {
    const request = new AbortController();
    let url = '';
    onCleanup(() => { request.abort(); if (url) URL.revokeObjectURL(url); });
    source.value = '';
    failed.value = false;
    try {
        const blob = await fetchPageImage(src, request.signal);
        if (request.signal.aborted) return;
        url = URL.createObjectURL(blob);
        source.value = url;
    } catch {
        if (!request.signal.aborted) failed.value = true;
    }
}, { immediate: true });

const select = () => {
    const pos = props.getPos();
    if (props.editor.isEditable && typeof pos === 'number') props.editor.commands.setNodeSelection(pos);
};
const setWidth = (width: number) => {
    if (props.editor.isEditable) props.updateAttributes({ width: Math.max(1, Math.min(100, Math.round(width))) });
};
const setAlignment = (align: ImageAlignment) => {
    if (props.editor.isEditable) props.updateAttributes({ align });
};
const remove = () => { if (props.editor.isEditable) props.deleteNode(); };
const startResize = (event: PointerEvent, corner: string) => {
    const box = frame.value?.getBoundingClientRect();
    const parent = container.value?.getBoundingClientRect().width;
    if (!props.editor.isEditable || !box?.width || !box.height || !parent) return;
    event.preventDefault();
    const handle = event.currentTarget as HTMLButtonElement;
    handle.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, width: box.width,
        ratio: box.height / box.width, parent, dx: corner.endsWith('e') ? 1 : -1, dy: corner.startsWith('s') ? 1 : -1 };
};
const moveResize = (event: PointerEvent) => {
    if (!drag || drag.id !== event.pointerId) return;
    const deltaX = (event.clientX - drag.x) * drag.dx;
    const deltaY = (event.clientY - drag.y) * drag.dy;
    const deltaWidth = (deltaX + drag.ratio * deltaY) / (1 + drag.ratio ** 2);
    draggingWidth.value = Math.max(1, Math.min(100, Math.round(100 * (drag.width + deltaWidth) / drag.parent)));
};
const endResize = (event: PointerEvent, commit: boolean) => {
    if (drag?.id !== event.pointerId) return;
    if (commit && draggingWidth.value !== null) setWidth(draggingWidth.value);
    drag = null;
    draggingWidth.value = null;
};
</script>

<template>
    <NodeViewWrapper as="figure" contenteditable="false" class="my-3" style="break-inside: avoid" data-document-page>
        <div ref="container">
            <div ref="frame" class="relative" :class="{ 'ml-auto': attrs.align !== 'left', 'mr-auto': attrs.align !== 'right', 'ring-2 ring-blue-700': selected }" :style="{ width: currentWidth + '%' }">
                <img v-if="source" :src="source" :alt="`${attrs.sourceDocument}, página ${attrs.pageNumber}`" data-drag-handle decoding="async"
                    class="block h-auto w-full cursor-grab" @click="select" />
                <button v-else type="button" class="plain-button w-full" @click="failed ? retryKey++ : select()">
                    {{ failed ? 'Reintentar carga de imagen' : 'Cargando página…' }}
                </button>
                <template v-if="selected && editor.isEditable">
                    <button v-for="corner in corners" :key="corner" type="button" class="corner" :class="corner"
                        aria-label="Ajustar tamaño de la imagen" title="Arrastrar para ajustar. Use las flechas para cambiar el tamaño."
                        @pointerdown.stop="startResize($event, corner)" @pointermove.stop="moveResize"
                        @pointerup.stop="endResize($event, true)" @pointercancel="endResize($event, false)"
                        @lostpointercapture="endResize($event, false)"
                        @keydown.left.prevent="setWidth(currentWidth - 1)" @keydown.right.prevent="setWidth(currentWidth + 1)" />
                </template>
            </div>
        </div>
        <div v-if="selected && editor.isEditable" class="my-2 flex flex-wrap items-center gap-2 text-sm" data-image-controls>
            <span>{{ currentWidth }} %</span>
            <button v-for="width in [25, 50, 75, 100]" :key="width" type="button" class="plain-button"
                :aria-pressed="attrs.width === width" @click="setWidth(width)">{{ width === 100 ? '100 % · Ancho completo' : width + ' %' }}</button>
            <button v-for="(label, align) in alignmentLabels" :key="align" type="button" class="plain-button"
                :aria-pressed="attrs.align === align" @click="setAlignment(align)">{{ label }}</button>
            <button type="button" class="plain-button" @click="remove">Eliminar imagen</button>
        </div>
    </NodeViewWrapper>
</template>

<style scoped>
.corner { position: absolute; width: 1rem; height: 1rem; background: white; border: 2px solid #1d4ed8; touch-action: none; }
.nw { top: -0.4rem; left: -0.4rem; cursor: nwse-resize; }
.ne { top: -0.4rem; right: -0.4rem; cursor: nesw-resize; }
.sw { bottom: -0.4rem; left: -0.4rem; cursor: nesw-resize; }
.se { bottom: -0.4rem; right: -0.4rem; cursor: nwse-resize; }
@media print { .corner, [data-image-controls] { display: none; } }
</style>
