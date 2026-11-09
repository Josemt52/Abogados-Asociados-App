import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VueWrapper } from '@vue/test-utils';
import type { Editor } from '@tiptap/core';
import { EditorContent } from '@tiptap/vue-3';
import RichTextEditor from '@/components/RichTextEditor.vue';

const emptyDocument = {
    type: 'doc',
    content: [{ type: 'paragraph', attrs: { textAlign: 'left' } }],
};

let wrapper: VueWrapper | null = null;

const waitForEditor = async (): Promise<void> => {
    await vi.waitFor(() => {
        expect(wrapper?.find('[role="textbox"]').exists()).toBe(true);
    });
};

afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    document.body.replaceChildren();
    vi.restoreAllMocks();
});

describe('RichTextEditor', () => {
    it('muestra herramientas de formato, listas y sangría', async () => {
        wrapper = mount(RichTextEditor, {
            props: { modelValue: emptyDocument },
        });
        await waitForEditor();

        expect(wrapper.get('[role="toolbar"]').attributes('aria-label')).toBe(
            'Herramientas de formato',
        );
        expect(wrapper.get('section').classes()).toContain('overflow-clip');
        expect(wrapper.get('[role="toolbar"]').classes()).toEqual(
            expect.arrayContaining(['sticky', 'top-0', 'z-10']),
        );
        expect(wrapper.get('[role="textbox"]').attributes('aria-label')).toBe(
            'Contenido de la resolución',
        );

        const labels = wrapper
            .findAll('button[aria-label]')
            .map((button) => button.attributes('aria-label'));

        expect(labels).toEqual([
            'Deshacer',
            'Rehacer',
            'Negrita',
            'Subrayado',
            'Cursiva',
            'Alinear a la izquierda',
            'Centrar',
            'Alinear a la derecha',
            'Justificar',
            'Lista numerada',
            'Lista con viñetas',
            'Lista con guiones',
            'Aumentar sangría de lista',
            'Reducir sangría de lista',
        ]);
        expect(wrapper.find('[aria-label="Insertar enlace"]').exists()).toBe(false);
        expect(wrapper.find('[aria-label="Insertar imagen"]').exists()).toBe(false);
    });

    it('activa negrita, alineación y tamaño desde la barra', async () => {
        wrapper = mount(RichTextEditor, {
            props: { modelValue: emptyDocument },
        });
        await waitForEditor();

        const bold = wrapper.get('button[aria-label="Negrita"]');
        await bold.trigger('click');
        expect(bold.attributes('aria-pressed')).toBe('true');

        const center = wrapper.get('button[aria-label="Centrar"]');
        await center.trigger('click');
        expect(center.attributes('aria-pressed')).toBe('true');

        const size = wrapper.get('select[aria-label="Tamaño de texto"]');
        await size.setValue('14pt');
        expect((size.element as HTMLSelectElement).value).toBe('14pt');
    });
    it('crea numeración, cambia a guiones y conserva su estructura al recargar', async () => {
        wrapper = mount(RichTextEditor, { props: { modelValue: {
            type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Primer punto' }] }],
        } } });
        await waitForEditor();
        await wrapper.get('button[aria-label="Lista numerada"]').trigger('click');
        expect(wrapper.find('[role="textbox"] ol li').exists()).toBe(true);
        await wrapper.get('button[aria-label="Lista con guiones"]').trigger('click');
        expect(wrapper.find('[role="textbox"] ul[data-marker="dash"] li').exists()).toBe(true);
        const events = wrapper.emitted('update:modelValue')!;
        const saved = events[events.length - 1][0] as Record<string, unknown>;
        wrapper.unmount();
        wrapper = mount(RichTextEditor, { props: { modelValue: saved } });
        await waitForEditor();
        expect(wrapper.get('[role="textbox"] ul').attributes('data-marker')).toBe('dash');
        expect(wrapper.text()).toContain('Primer punto');
        await wrapper.get('button[aria-label="Lista con viñetas"]').trigger('click');
        expect(wrapper.get('[role="textbox"] ul').attributes('data-marker')).toBe('bullet');
        await wrapper.get('button[aria-label="Lista con viñetas"]').trigger('click');
        expect(wrapper.find('[role="textbox"] ul').exists()).toBe(false);
    });
    it('permite cursiva y desactiva los controles al guardar', async () => {
        wrapper = mount(RichTextEditor, { props: { modelValue: emptyDocument } });
        await waitForEditor();
        await wrapper.get('button[aria-label="Cursiva"]').trigger('click');
        expect(wrapper.get('button[aria-label="Cursiva"]').attributes('aria-pressed')).toBe('true');
        await wrapper.setProps({ disabled: true });
        expect(wrapper.get('button[aria-label="Lista numerada"]').attributes('disabled')).toBeDefined();
        expect(wrapper.get('button[aria-label="Cursiva"]').attributes('disabled')).toBeDefined();
    });

    it('permite empezar a escribir al pulsar el espacio vacío de la hoja', async () => {
        wrapper = mount(RichTextEditor, {
            attachTo: document.body,
            props: { modelValue: {
                type: 'doc',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Texto inicial' }] }],
            } },
        });
        await waitForEditor();
        const instance = wrapper.getComponent(EditorContent).props('editor') as Editor;
        instance.commands.setTextSelection(1);

        wrapper.get('[data-testid="editor-paper"]').element.dispatchEvent(new MouseEvent('mousedown', {
            button: 0, bubbles: true, cancelable: true,
        }));

        expect(instance.state.selection.from).toBe(instance.state.doc.content.size - 1);
        expect(document.activeElement).toBe(wrapper.get('[role="textbox"]').element);
        instance.commands.insertContent(' añadido');
        expect(wrapper.get('[role="textbox"]').text()).toBe('Texto inicial añadido');
        expect(wrapper.emitted('update:modelValue')).toBeTruthy();
    });

    it('sitúa el cursor junto a la línea pulsada desde los márgenes sin desplazar la hoja', async () => {
        wrapper = mount(RichTextEditor, {
            props: { modelValue: {
                type: 'doc',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Texto inicial' }] }],
            } },
        });
        await waitForEditor();
        const instance = wrapper.getComponent(EditorContent).props('editor') as Editor;
        vi.spyOn(instance.view.dom, 'getBoundingClientRect').mockReturnValue({
            left: 100, right: 600, top: 200, bottom: 900, width: 500, height: 700,
        } as DOMRect);
        const locatePosition = vi.spyOn(instance.view, 'posAtCoords').mockReturnValue({ pos: 4, inside: 0 });

        await wrapper.get('[data-testid="editor-paper"]').trigger('mousedown', {
            button: 0, clientX: 70, clientY: 240,
        });

        expect(locatePosition).toHaveBeenCalledWith({ left: 101, top: 240 });
        expect(instance.state.selection.from).toBe(4);
    });

    it('conserva el formato elegido al enfocar de nuevo una hoja vacía', async () => {
        wrapper = mount(RichTextEditor, { attachTo: document.body, props: { modelValue: emptyDocument } });
        await waitForEditor();
        await wrapper.get('button[aria-label="Negrita"]').trigger('click');

        wrapper.get('[data-testid="editor-paper"]').element.dispatchEvent(new MouseEvent('mousedown', {
            button: 0, bubbles: true, cancelable: true,
        }));

        const instance = wrapper.getComponent(EditorContent).props('editor') as Editor;
        expect(document.activeElement).toBe(wrapper.get('[role="textbox"]').element);
        instance.commands.insertContent('Texto en negrita');
        expect(wrapper.get('[role="textbox"] strong').text()).toBe('Texto en negrita');
    });

    it('respeta el foco de la cabecera y no activa la escritura mientras está deshabilitado', async () => {
        wrapper = mount(RichTextEditor, {
            attachTo: document.body,
            props: { modelValue: emptyDocument },
            slots: { 'before-content': '<label>Expediente<input id="test-header" /></label>' },
        });
        await waitForEditor();
        const input = wrapper.get<HTMLInputElement>('#test-header');
        input.element.focus();
        await input.trigger('mousedown', { button: 0 });
        expect(document.activeElement).toBe(input.element);

        await wrapper.setProps({ disabled: true });
        await wrapper.get('[data-testid="editor-paper"]').trigger('mousedown', { button: 0 });
        expect(document.activeElement).toBe(input.element);
        expect(wrapper.get('[role="textbox"]').attributes('contenteditable')).toBe('false');
    });
});
