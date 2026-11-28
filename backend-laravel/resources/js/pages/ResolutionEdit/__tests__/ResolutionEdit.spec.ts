import { defineComponent } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ResolutionEdit from '@/pages/ResolutionEdit/ResolutionEdit.vue';

const mocks = vi.hoisted(() => ({
    getEditor: vi.fn(),
    saveEditor: vi.fn(),
    finalizeEditor: vi.fn(),
    push: vi.fn(),
    toastSuccess: vi.fn(),
    toastError: vi.fn(),
    leaveGuard: vi.fn(),
    updateGuard: vi.fn(),
}));

vi.mock('vue-router', () => ({
    onBeforeRouteLeave: mocks.leaveGuard,
    onBeforeRouteUpdate: mocks.updateGuard,
    useRoute: () => ({
        params: { expedienteId: '10', resolucionId: '20' },
    }),
    useRouter: () => ({
        push: mocks.push,
    }),
}));

vi.mock('@/api', () => ({
    expedientesAPI: {
        getEditorResolucion: mocks.getEditor,
        guardarEditorResolucion: mocks.saveEditor,
        finalizarEditorResolucion: mocks.finalizeEditor,
    },
}));

vi.mock('@/composables/useToast', () => ({
    useToast: () => ({
        success: mocks.toastSuccess,
        error: mocks.toastError,
    }),
}));

const editorPayload = {
    expediente_id: 10,
    resolucion_id: 20,
    numero: 4,
    estado: 'pendiente' as const,
    document_name: 'expediente_resolucion_4.docx',
    header: [{ label: 'Expediente', value: 'EXP-ORIGINAL' }],
    header_data: {
        numero: 'EXP-ORIGINAL',
        materia: 'Materia original',
        juzgado: '',
        especialista: '',
        tercero: '',
        demandado: '',
        demandante: '',
    },
    content: {
        type: 'doc',
        content: [{ type: 'paragraph', attrs: { textAlign: 'left' } }],
    },
    version: 0,
    saved_at: null,
};

const RichTextEditorStub = defineComponent({
    name: 'RichTextEditor',
    props: {
        modelValue: { type: Object, required: true },
        disabled: Boolean,
        ariaLabel: String,
    },
    emits: ['update:modelValue'],
    template: '<div><slot name="before-content" /></div>',
});

describe('ResolutionEdit', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.getEditor.mockResolvedValue(structuredClone(editorPayload));
        mocks.saveEditor.mockImplementation(
            async (
                _expedienteId: number,
                _resolucionId: number,
                content: object,
                headerData: object,
            ) => ({
                ...structuredClone(editorPayload),
                content,
                header_data: headerData,
                version: 1,
            }),
        );
    });

    it('guarda los cambios de la cabecera junto con el borrador', async () => {
        const wrapper = mount(ResolutionEdit, {
            global: {
                stubs: { RichTextEditor: RichTextEditorStub },
            },
        });
        await flushPromises();

        const numberInput = wrapper.get<HTMLInputElement>('#header-numero');
        const materiaInput = wrapper.get<HTMLInputElement>('#header-materia');
        expect(numberInput.element.value).toBe('EXP-ORIGINAL');

        await numberInput.setValue('EXP-ACTUALIZADO');
        await materiaInput.setValue('Materia actualizada');

        const saveButton = wrapper
            .findAll('button')
            .find((button) => button.text().trim() === 'Guardar');
        expect(saveButton).toBeDefined();
        expect(saveButton?.attributes('disabled')).toBeUndefined();

        await saveButton?.trigger('click');
        await flushPromises();

        expect(mocks.saveEditor).toHaveBeenCalledWith(
            10,
            20,
            editorPayload.content,
            expect.objectContaining({
                numero: 'EXP-ACTUALIZADO',
                materia: 'Materia actualizada',
            }),
            0,
        );
        expect(mocks.toastSuccess).toHaveBeenCalledWith('Borrador guardado correctamente.');

        wrapper.unmount();
    });

    it('mantiene la cabecera fuera del área desplazable del editor', async () => {
        const wrapper = mount(ResolutionEdit, {
            global: {
                stubs: { RichTextEditor: RichTextEditorStub },
            },
        });
        await flushPromises();

        expect(wrapper.get('main[aria-label="Editor de resolución"]').classes()).toEqual(
            expect.arrayContaining(['flex', 'h-dvh', 'flex-col', 'overflow-hidden']),
        );
        expect(wrapper.get('header').classes()).toContain('shrink-0');
        expect(wrapper.get('header').classes()).not.toContain('sticky');
        expect(wrapper.get('[data-testid="resolution-editor-scroll"]').classes()).toEqual(
            expect.arrayContaining(['min-h-0', 'flex-1', 'overflow-y-auto']),
        );

        wrapper.unmount();
    });

    it('solicita actualizar el estado al volver al expediente después de incorporar la resolución', async () => {
        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
        mocks.finalizeEditor.mockResolvedValue({});
        const wrapper = mount(ResolutionEdit, {
            global: { stubs: { RichTextEditor: RichTextEditorStub } },
        });
        await flushPromises();

        const finalize = wrapper.findAll('button').find((button) => button.text() === 'Terminar e incorporar');
        expect(finalize).toBeDefined();
        await finalize?.trigger('click');
        await flushPromises();

        expect(mocks.finalizeEditor).toHaveBeenCalledExactlyOnceWith(10, 20, 0);
        expect(mocks.push).toHaveBeenCalledExactlyOnceWith({
            name: 'expediente-detail',
            params: { id: 10 },
            query: { actualizarEstado: '1', resolucion: '4' },
        });
        confirm.mockRestore();
        wrapper.unmount();
    });

    it('guarda con Ctrl+S sin abrir el diálogo de guardar página del navegador', async () => {
        const wrapper = mount(ResolutionEdit, {
            global: { stubs: { RichTextEditor: RichTextEditorStub } },
        });
        await flushPromises();
        await wrapper.get('#header-materia').setValue('Materia corregida');

        const event = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true });
        wrapper.get('#header-materia').element.dispatchEvent(event);
        await flushPromises();

        expect(event.defaultPrevented).toBe(true);
        expect(mocks.saveEditor).toHaveBeenCalledOnce();
        expect(mocks.toastSuccess).toHaveBeenCalledWith('Borrador guardado correctamente.');
        wrapper.unmount();
    });

    it('protege cambios al pasar directamente a otra resolución del mismo editor', async () => {
        const wrapper = mount(ResolutionEdit, {
            global: { stubs: { RichTextEditor: RichTextEditorStub } },
        });
        await flushPromises();
        await wrapper.get('#header-materia').setValue('Sin guardar');
        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
        const guard = mocks.updateGuard.mock.calls[mocks.updateGuard.mock.calls.length - 1]?.[0] as (
            to: { params: Record<string, string> }, from: { params: Record<string, string> },
        ) => boolean;

        expect(guard(
            { params: { expedienteId: '10', resolucionId: '21' } },
            { params: { expedienteId: '10', resolucionId: '20' } },
        )).toBe(false);
        expect(confirm).toHaveBeenCalledOnce();
        expect(guard(
            { params: { expedienteId: '10', resolucionId: '20' } },
            { params: { expedienteId: '10', resolucionId: '20' } },
        )).toBe(true);
        confirm.mockRestore();
        wrapper.unmount();
    });

    it('evita abandonar el editor o duplicar el guardado mientras se guarda el borrador', async () => {
        let finishSave!: (value: typeof editorPayload) => void;
        mocks.saveEditor.mockReturnValue(new Promise(resolve => { finishSave = resolve; }));
        const wrapper = mount(ResolutionEdit, {
            global: { stubs: { RichTextEditor: RichTextEditorStub } },
        });
        await flushPromises();
        await wrapper.get('#header-materia').setValue('Materia corregida');
        await wrapper.get('main').trigger('keydown', { key: 's', ctrlKey: true });
        await wrapper.get('main').trigger('keydown', { key: 's', ctrlKey: true });

        expect(mocks.saveEditor).toHaveBeenCalledOnce();
        const guard = mocks.leaveGuard.mock.calls[mocks.leaveGuard.mock.calls.length - 1]?.[0] as (to: { name: string }) => boolean;
        expect(guard({ name: 'expediente-detail' })).toBe(false);
        expect(guard({ name: 'login' })).toBe(true);

        finishSave(structuredClone(editorPayload));
        await flushPromises();
        expect(guard({ name: 'expediente-detail' })).toBe(true);
        wrapper.unmount();
    });
});
