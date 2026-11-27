<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Extension, type Editor, type JSONContent } from '@tiptap/core';
import TextAlign from '@tiptap/extension-text-align';
import { FontSize, TextStyle } from '@tiptap/extension-text-style';
import StarterKit from '@tiptap/starter-kit';
import { EditorContent, useEditor } from '@tiptap/vue-3';
import { Selection } from '@tiptap/pm/state';
import { DocumentPage } from './editor/documentPage';
import DocumentImportTool from './editor/DocumentImportTool.vue';
import type { ResolutionScope } from '@/api/resolutionImports';
import {
    Bold,
    Italic,
    List,
    ListIndentDecrease,
    ListIndentIncrease,
    ListMinus,
    ListOrdered,
    Redo2,
    TextAlignCenter,
    TextAlignEnd,
    TextAlignJustify,
    TextAlignStart,
    Underline,
    Undo2,
} from '@lucide/vue';

type TextAlignment = 'left' | 'center' | 'right' | 'justify';

const props = withDefaults(
    defineProps<{
        modelValue: JSONContent;
        disabled?: boolean;
        ariaLabel?: string;
        resolutionScope?: ResolutionScope;
    }>(),
    {
        disabled: false,
        ariaLabel: 'Contenido de la resolución',
    },
);

const emit = defineEmits<{
    'update:modelValue': [content: JSONContent];
    change: [content: JSONContent];
    importing: [active: boolean];
}>();

const fontSizes = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24];
const activeBold = ref(false);
const activeUnderline = ref(false);
const activeItalic = ref(false);
const activeOrderedList = ref(false);
const activeBulletList = ref(false);
const activeDashList = ref(false);
const canIndent = ref(false);
const canOutdent = ref(false);
const activeAlignment = ref<TextAlignment>('left');
const selectedFontSize = ref('12pt');
const canUndo = ref(false);
const canRedo = ref(false);

const syncToolbarState = (instance: Editor): void => {
    activeBold.value = instance.isActive('bold');
    activeUnderline.value = instance.isActive('underline');
    activeItalic.value = instance.isActive('italic');
    activeOrderedList.value = instance.isActive('orderedList');
    const marker = instance.getAttributes('bulletList').marker;
    activeBulletList.value = instance.isActive('bulletList') && marker !== 'dash';
    activeDashList.value = instance.isActive('bulletList') && marker === 'dash';
    const position = instance.state.selection.$from;
    let listDepth = 0;
    for (let depth = 0; depth <= position.depth; depth++) {
        if (['bulletList', 'orderedList'].includes(position.node(depth).type.name)) listDepth++;
    }
    canIndent.value = listDepth < 8 && instance.can().sinkListItem('listItem');
    canOutdent.value = instance.can().liftListItem('listItem');
    canUndo.value = instance.can().undo();
    canRedo.value = instance.can().redo();

    const fontSize = instance.getAttributes('textStyle').fontSize;
    selectedFontSize.value =
        typeof fontSize === 'string' && /^\d{1,2}pt$/.test(fontSize) ? fontSize : '12pt';

    activeAlignment.value =
        (['center', 'right', 'justify'] as const).find((alignment) =>
            instance.isActive({ textAlign: alignment }),
        ) ?? 'left';
};

const ListMarker = Extension.create({
    name: 'listMarker',
    addGlobalAttributes() {
        return [{
            types: ['bulletList'],
            attributes: {
                marker: {
                    default: 'bullet',
                    parseHTML: element => element.getAttribute('data-marker') === 'dash' ? 'dash' : 'bullet',
                    renderHTML: attributes => ({ 'data-marker': attributes.marker }),
                },
            },
        }];
    },
});

const editor = useEditor({
    content: props.modelValue,
    editable: !props.disabled,
    extensions: [
        StarterKit.configure({
            blockquote: false,
            bulletList: { keepMarks: true },
            code: false,
            codeBlock: false,
            heading: false,
            horizontalRule: false,
            link: false,
            orderedList: { keepMarks: true },
            strike: false,
            trailingNode: false,
        }),
        TextStyle,
        ListMarker,
        DocumentPage.configure({ scope: props.resolutionScope }),
        FontSize,
        TextAlign.configure({
            types: ['paragraph'],
            alignments: ['left', 'center', 'right', 'justify'],
            defaultAlignment: 'left',
        }),
    ],
    editorProps: {
        attributes: {
            class: 'legal-editor-content',
            role: 'textbox',
            'aria-multiline': 'true',
            'aria-label': props.ariaLabel,
        },
    },
    onCreate: ({ editor: instance }) => syncToolbarState(instance),
    onSelectionUpdate: ({ editor: instance }) => syncToolbarState(instance),
    onUpdate: ({ editor: instance }) => {
        syncToolbarState(instance);
        const content = instance.getJSON();
        emit('update:modelValue', content);
        emit('change', content);
    },
});

const isUnavailable = computed(() => props.disabled || !editor.value);

const focusFromPaper = (event: MouseEvent): void => {
    const instance = editor.value;
    const target = event.target;

    if (!instance || props.disabled || event.button !== 0 || !(target instanceof Element)) {
        return;
    }

    // Let text selection and the editable header keep their native behavior.
    if (target.closest('[data-editor-header], input, textarea, select, button, a')) {
        return;
    }
    if (instance.view.dom.contains(target) && target !== instance.view.dom) {
        return;
    }

    event.preventDefault();
    const bounds = instance.view.dom.getBoundingClientRect();
    const position = bounds.width > 0 && bounds.height > 0
        ? instance.view.posAtCoords({
            left: Math.max(bounds.left + 1, Math.min(event.clientX, bounds.right - 1)),
            top: Math.max(bounds.top + 1, Math.min(event.clientY, bounds.bottom - 1)),
        })?.pos
        : null;

    const selection = position !== null && position !== undefined
        ? Selection.near(instance.state.doc.resolve(position))
        : event.clientY < bounds.top
            ? Selection.atStart(instance.state.doc)
            : Selection.atEnd(instance.state.doc);
    const transaction = instance.state.tr.setSelection(selection);
    if (selection.eq(instance.state.selection) && instance.state.storedMarks) {
        transaction.setStoredMarks(instance.state.storedMarks);
    }
    instance.view.dispatch(transaction);
    // Tiptap defers focus until the next frame; focus now so the first keystroke is kept.
    instance.view.focus();
};

const runCommand = (command: (instance: Editor) => void): void => {
    const instance = editor.value;

    if (!instance || props.disabled) {
        return;
    }

    command(instance);
    syncToolbarState(instance);
};

const toggleBold = (): void =>
    runCommand((instance) => {
        instance.chain().focus().toggleBold().run();
    });

const toggleUnderline = (): void =>
    runCommand((instance) => {
        instance.chain().focus().toggleUnderline().run();
    });

const toggleItalic = () => runCommand(instance => { instance.chain().focus().toggleItalic().run(); });
const toggleOrderedList = () => runCommand(instance => { instance.chain().focus().toggleOrderedList().run(); });
const toggleBulletList = (marker: 'bullet' | 'dash') => runCommand(instance => {
    if (instance.isActive('bulletList') && instance.getAttributes('bulletList').marker !== marker) {
        instance.chain().focus().updateAttributes('bulletList', { marker }).run();
    } else if (instance.isActive('bulletList')) {
        instance.chain().focus().toggleBulletList().run();
    } else {
        instance.chain().focus().toggleBulletList().updateAttributes('bulletList', { marker }).run();
    }
});
const indent = () => runCommand(instance => {
    if (canIndent.value) instance.chain().focus().sinkListItem('listItem').run();
});
const outdent = () => runCommand(instance => { instance.chain().focus().liftListItem('listItem').run(); });

const undo = (): void =>
    runCommand((instance) => {
        instance.chain().focus().undo().run();
    });

const redo = (): void =>
    runCommand((instance) => {
        instance.chain().focus().redo().run();
    });

const setAlignment = (alignment: TextAlignment): void =>
    runCommand((instance) => {
        instance.chain().focus().setTextAlign(alignment).run();
    });

const handleFontSizeChange = (event: Event): void => {
    const target = event.target as HTMLSelectElement;
    const fontSize = target.value;

    if (!/^\d{1,2}pt$/.test(fontSize)) {
        return;
    }

    runCommand((instance) => {
        instance.chain().focus().setFontSize(fontSize).run();
    });
};

const controlClasses = (active = false): string[] => [
    'inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md border px-3 py-2 text-base font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-gray-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40',
    active
        ? 'border-gray-800 bg-gray-800 text-white'
        : 'border-gray-300 bg-white text-gray-800 hover:bg-gray-100',
];

watch(
    () => props.disabled,
    (disabled) => editor.value?.setEditable(!disabled),
);

watch(
    () => props.modelValue,
    (content) => {
        const instance = editor.value;

        if (!instance || JSON.stringify(instance.getJSON()) === JSON.stringify(content)) {
            return;
        }

        instance.commands.setContent(content, { emitUpdate: false });
        syncToolbarState(instance);
    },
    { deep: true },
);
</script>

<template>
    <section class="overflow-clip rounded-xl border border-gray-300 bg-gray-100 shadow-sm">
        <div
            class="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-gray-300 bg-white p-3"
            role="toolbar"
            aria-label="Herramientas de formato"
        >
            <button
                type="button"
                :class="controlClasses()"
                :disabled="isUnavailable || !canUndo"
                title="Deshacer (Ctrl+Z)"
                aria-label="Deshacer"
                @click="undo"
            >
                <Undo2 class="h-5 w-5" aria-hidden="true" />
            </button>
            <button
                type="button"
                :class="controlClasses()"
                :disabled="isUnavailable || !canRedo"
                title="Rehacer (Ctrl+Y)"
                aria-label="Rehacer"
                @click="redo"
            >
                <Redo2 class="h-5 w-5" aria-hidden="true" />
            </button>

            <span class="mx-1 h-8 w-px bg-gray-300" aria-hidden="true" />

            <button
                type="button"
                :class="controlClasses(activeBold)"
                :disabled="isUnavailable"
                :aria-pressed="activeBold"
                title="Negrita (Ctrl+B)"
                aria-label="Negrita"
                @click="toggleBold"
            >
                <Bold class="h-5 w-5" aria-hidden="true" />
            </button>
            <button
                type="button"
                :class="controlClasses(activeUnderline)"
                :disabled="isUnavailable"
                :aria-pressed="activeUnderline"
                title="Subrayado (Ctrl+U)"
                aria-label="Subrayado"
                @click="toggleUnderline"
            >
                <Underline class="h-5 w-5" aria-hidden="true" />
            </button>

            <button
                type="button"
                :class="controlClasses(activeItalic)"
                :disabled="isUnavailable"
                :aria-pressed="activeItalic"
                title="Cursiva (Ctrl+I)"
                aria-label="Cursiva"
                @click="toggleItalic"
            >
                <Italic class="h-5 w-5" aria-hidden="true" />
            </button>
            <label class="flex min-h-11 items-center gap-2 rounded-md border border-gray-300 bg-white px-3">
                <span class="text-sm font-medium text-gray-700">Tamaño</span>
                <select
                    :value="selectedFontSize"
                    :disabled="isUnavailable"
                    class="bg-white py-2 text-sm font-medium text-gray-900 focus:outline-none"
                    aria-label="Tamaño de texto"
                    @change="handleFontSizeChange"
                >
                    <option v-for="size in fontSizes" :key="size" :value="`${size}pt`">
                        {{ size }}
                    </option>
                </select>
            </label>

            <span class="mx-1 h-8 w-px bg-gray-300" aria-hidden="true" />

            <button
                type="button"
                :class="controlClasses(activeAlignment === 'left')"
                :disabled="isUnavailable"
                :aria-pressed="activeAlignment === 'left'"
                title="Alinear a la izquierda"
                aria-label="Alinear a la izquierda"
                @click="setAlignment('left')"
            >
                <TextAlignStart class="h-5 w-5" aria-hidden="true" />
            </button>
            <button
                type="button"
                :class="controlClasses(activeAlignment === 'center')"
                :disabled="isUnavailable"
                :aria-pressed="activeAlignment === 'center'"
                title="Centrar"
                aria-label="Centrar"
                @click="setAlignment('center')"
            >
                <TextAlignCenter class="h-5 w-5" aria-hidden="true" />
            </button>
            <button
                type="button"
                :class="controlClasses(activeAlignment === 'right')"
                :disabled="isUnavailable"
                :aria-pressed="activeAlignment === 'right'"
                title="Alinear a la derecha"
                aria-label="Alinear a la derecha"
                @click="setAlignment('right')"
            >
                <TextAlignEnd class="h-5 w-5" aria-hidden="true" />
            </button>
            <button
                type="button"
                :class="controlClasses(activeAlignment === 'justify')"
                :disabled="isUnavailable"
                :aria-pressed="activeAlignment === 'justify'"
                title="Justificar"
                aria-label="Justificar"
                @click="setAlignment('justify')"
            >
                <TextAlignJustify class="h-5 w-5" aria-hidden="true" />
            </button>
            <div class="flex w-full flex-wrap gap-2 border-t border-gray-200 pt-3" role="group" aria-label="Listas y sangría">
                <DocumentImportTool v-if="editor && resolutionScope" :editor="editor" :scope="resolutionScope"
                    :disabled="isUnavailable" @importing="emit('importing', $event)" />
                <button
                    type="button"
                    :class="controlClasses(activeOrderedList)"
                    :disabled="isUnavailable"
                    :aria-pressed="activeOrderedList"
                    title="Lista numerada"
                    aria-label="Lista numerada"
                    @click="toggleOrderedList"
                >
                    <ListOrdered class="h-5 w-5" aria-hidden="true" />
                </button>
                <button
                    type="button"
                    :class="controlClasses(activeBulletList)"
                    :disabled="isUnavailable"
                    :aria-pressed="activeBulletList"
                    title="Lista con viñetas"
                    aria-label="Lista con viñetas"
                    @click="toggleBulletList('bullet')"
                >
                    <List class="h-5 w-5" aria-hidden="true" />
                </button>
                <button
                    type="button"
                    :class="controlClasses(activeDashList)"
                    :disabled="isUnavailable"
                    :aria-pressed="activeDashList"
                    title="Lista con guiones"
                    aria-label="Lista con guiones"
                    @click="toggleBulletList('dash')"
                >
                    <ListMinus class="h-5 w-5" aria-hidden="true" />
                </button>
                <button
                    type="button"
                    :class="controlClasses()"
                    :disabled="isUnavailable || !canIndent"
                    title="Aumentar sangría de lista"
                    aria-label="Aumentar sangría de lista"
                    @click="indent"
                >
                    <ListIndentIncrease class="h-5 w-5" aria-hidden="true" />
                </button>
                <button
                    type="button"
                    :class="controlClasses()"
                    :disabled="isUnavailable || !canOutdent"
                    title="Reducir sangría de lista"
                    aria-label="Reducir sangría de lista"
                    @click="outdent"
                >
                    <ListIndentDecrease class="h-5 w-5" aria-hidden="true" />
                </button>
            </div>
        </div>

        <div class="overflow-x-auto p-3 sm:p-6">
            <div
                data-testid="editor-paper"
                class="mx-auto flex min-h-[70rem] w-full max-w-[52rem] cursor-text flex-col bg-white px-4 py-8 shadow sm:px-10 sm:py-10"
                @mousedown="focusFromPaper"
            >
                <div v-if="$slots['before-content']" data-editor-header class="shrink-0 cursor-auto">
                    <slot name="before-content" />
                </div>
                <p class="mb-2 text-sm text-gray-600">Haga clic en el área en blanco para escribir el texto de la resolución.</p>
                <EditorContent v-if="editor" class="legal-editor-body flex flex-1 flex-col" :editor="editor" />
            </div>
        </div>
    </section>
</template>

<style scoped>
:deep(.legal-editor-content) {
    flex: 1;
    min-height: 48rem;
    border: 1px solid #d1d5db;
    border-radius: 0.375rem;
    padding: 0.75rem 1rem;
    outline: none;
    cursor: text;
    color: #111827;
    font-family: Arial, sans-serif;
    font-size: 12pt;
    line-height: 1.5;
}

:deep(.legal-editor-content p) {
    min-height: 1.5em;
    margin: 0 0 0.65rem;
    white-space: pre-wrap;
}

:deep(.legal-editor-content p:last-child) {
    margin-bottom: 0;
}

:deep(.legal-editor-content ul), :deep(.legal-editor-content ol) {
    padding-left: 1.5em;
    margin: 0 0 0.65rem;
}
:deep(.legal-editor-content ul) { list-style-type: disc; }
:deep(.legal-editor-content ol) { list-style-type: decimal; }
:deep(.legal-editor-content ol[type="a"]) { list-style-type: lower-alpha; }
:deep(.legal-editor-content ol[type="A"]) { list-style-type: upper-alpha; }
:deep(.legal-editor-content ol[type="i"]) { list-style-type: lower-roman; }
:deep(.legal-editor-content ol[type="I"]) { list-style-type: upper-roman; }
:deep(.legal-editor-content ul[data-marker="dash"] > li::marker) { content: "–  "; }
:deep(.legal-editor-content li > p) { margin-bottom: 0.25rem; }

:deep(.legal-editor-content.ProseMirror-focused) {
    outline: none;
    border-color: #365e7d;
    box-shadow: 0 0 0 3px rgb(54 94 125 / 12%);
}
</style>
