import { flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Expediente, Resolucion, ResolucionesSnapshot } from '@/api';
import ExpedienteDocument from '@/components/ExpedienteDocument.vue';
import FileUploader from '@/components/FileUploader/FileUploader.vue';
import ExpedienteDetail from '@/pages/ExpedienteDetail/ExpedienteDetail.vue';

const mocks = vi.hoisted(() => ({
    getById: vi.fn(),
    getResoluciones: vi.fn(),
    update: vi.fn(),
    completarResolucion: vi.fn(),
    getUltimaResolucionPdf: vi.fn(),
    getResolucionPdf: vi.fn(),
}));

vi.mock('@/api', () => ({ expedientesAPI: mocks }));
vi.mock('@/composables/useToast', () => ({
    useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));

const expediente: Expediente = {
    id: 7, numero: '001-2026', materia: 'Civil', juzgado: null, especialista: null,
    tercero: null, demandado: null, demandante: null, estado: 'Pendiente de notificación.',
    archivo: true, nombre_archivo: 'expediente.pdf', ultima_resolucion: 4, created_at: '', updated_at: '',
};
const resolution: Resolucion = {
    id: 12, expediente_id: 7, numero: 4, estado: 'completada', es_documento_base: false,
    nombre_archivo: 'resolucion.docx', created_at: '', updated_at: '',
};
const base: Resolucion = {
    ...resolution, id: 10, numero: 2, estado: 'base', es_documento_base: true, nombre_archivo: 'original.docx',
};
const pending: Resolucion = { ...resolution, id: 13, numero: 5, estado: 'pendiente' };
const history: ResolucionesSnapshot = {
    ultima_resolucion: 4,
    resolucion_detectada: null,
    resoluciones: [base, { ...resolution, id: 11, numero: 3 }, pending, resolution],
};
const statusDialog = '[role="dialog"][aria-label="Cambiar estado del expediente"]';
const wrappers: ReturnType<typeof mount>[] = [];

const setup = async (query = '') => {
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/expedientes/:id', name: 'expediente-detail', component: ExpedienteDetail }],
    });
    await router.push(`/expedientes/7${query}`);
    const replace = vi.spyOn(router, 'replace');
    const wrapper = mount(ExpedienteDetail, {
        global: { plugins: [router], stubs: { Teleport: true, ExpedienteForm: true, ExpedienteDocument: true, FileUploader: true } },
    });
    wrappers.push(wrapper);
    await flushPromises();
    return { wrapper, router, replace };
};

const buttonNamed = (wrapper: ReturnType<typeof mount>, text: string) => {
    const button = wrapper.findAll('button').find((item) => item.text() === text);
    if (!button) throw new Error(`No se encontró el botón «${text}».`);
    return button;
};

beforeEach(() => {
    vi.resetAllMocks();
    mocks.getById.mockResolvedValue(expediente);
    mocks.getResoluciones.mockResolvedValue(history);
});

afterEach(() => {
    wrappers.splice(0).forEach(wrapper => wrapper.unmount());
});

describe('ExpedienteDetail', () => {
    it('abre el cambio de estado con el texto actual y limpia los parámetros del aviso', async () => {
        const { wrapper, router, replace } = await setup('?actualizarEstado=1&resolucion=4&origen=lista');
        const dialog = wrapper.get(statusDialog);

        expect(dialog.get<HTMLTextAreaElement>('textarea').element.value).toBe(expediente.estado);
        expect(dialog.text()).toContain('La resolución N.º 4 se incorporó al expediente. Actualice el estado actual.');
        expect(replace).toHaveBeenCalledExactlyOnceWith({ query: { origen: 'lista' } });
        expect(router.currentRoute.value.query).toEqual({ origen: 'lista' });

        await dialog.get('button[aria-label="Cerrar"]').trigger('click');
        expect(wrapper.find(statusDialog).exists()).toBe(false);
        await buttonNamed(wrapper, 'Cambiar estado').trigger('click');
        expect(wrapper.get(statusDialog).text()).not.toContain('se incorporó al expediente');
    });

    it('guarda el estado editado desde el aviso de incorporación', async () => {
        const { wrapper } = await setup('?actualizarEstado=1&resolucion=4');
        const dialog = wrapper.get(statusDialog);
        await dialog.get('textarea').setValue('Se notificó a las partes.');
        await dialog.get('form').trigger('submit');
        await flushPromises();

        expect(mocks.update).toHaveBeenCalledExactlyOnceWith(7, { estado: 'Se notificó a las partes.' });
        expect(wrapper.find(statusDialog).exists()).toBe(false);
    });

    it.each([
        { reloads: true, description: 'con el expediente actualizado' },
        { reloads: false, description: 'si falla la consulta del expediente actualizado' },
    ])('pide actualizar el estado después de incorporar un Word $description', async ({ reloads }) => {
        const { wrapper } = await setup();
        await buttonNamed(wrapper, 'Subir resolución terminada en Word').trigger('click');
        const file = new File(['Word'], 'resolucion_5.docx');
        const estado = reloads ? 'Pendiente de programación.' : expediente.estado;
        if (reloads) mocks.getById.mockResolvedValue({ ...expediente, estado });
        else mocks.getById.mockRejectedValue(new Error('Sin conexión'));
        mocks.getResoluciones.mockResolvedValue({
            ...history, ultima_resolucion: 5,
            resoluciones: [base, resolution, { ...pending, estado: 'completada' }],
        });

        await wrapper.getComponent(FileUploader).props('onUpload')(file);
        await flushPromises();

        expect(mocks.completarResolucion).toHaveBeenCalledExactlyOnceWith(7, 13, file, undefined);
        const dialog = wrapper.get(statusDialog);
        expect(dialog.get<HTMLTextAreaElement>('textarea').element.value).toBe(estado);
        expect(dialog.text()).toContain('La resolución N.º 5 se incorporó al expediente. Actualice el estado actual.');
    });

    it('deshabilita el estado actual mientras carga el historial y si solo hay una resolución pendiente y un documento base', async () => {
        let finishHistory!: (value: ResolucionesSnapshot) => void;
        mocks.getResoluciones.mockReturnValue(new Promise(resolve => { finishHistory = resolve; }));
        const { wrapper } = await setup();
        const button = buttonNamed(wrapper, 'Ver estado actual');

        expect(button.attributes('disabled')).toBeDefined();
        expect(button.attributes('title')).toBe('Cargando el historial de resoluciones.');

        finishHistory({ ...history, resoluciones: [base, pending] });
        await flushPromises();

        expect(button.attributes('disabled')).toBeDefined();
        expect(button.attributes('title')).toBe('El expediente aún no tiene resoluciones completadas.');
        expect(wrapper.findComponent(ExpedienteDocument).exists()).toBe(false);
    });

    it('abre el PDF de la resolución completada de mayor número en el visor', async () => {
        const { wrapper } = await setup();
        const button = buttonNamed(wrapper, 'Ver estado actual');
        expect(button.attributes('disabled')).toBeUndefined();
        await button.trigger('click');

        const document = wrapper.getComponent(ExpedienteDocument);
        expect(document.props('mode')).toBe('view');
        expect(document.props('title')).toBe('Estado actual · Resolución N.º 4');
        expect(document.props('filename')).toBe('resolucion_4.pdf');
        await document.props('source')?.();
        expect(mocks.getUltimaResolucionPdf).toHaveBeenCalledExactlyOnceWith(7);
    });

    it.each([
        { label: 'Imprimir resolución N.º 4', file: 'resolucion_4.pdf', id: resolution.id },
        { label: 'Imprimir documento base', file: 'original.pdf', id: base.id },
    ])('abre la preparación de impresión desde «$label»', async ({ label, file, id }) => {
        const { wrapper } = await setup();
        const print = wrapper.get(`button[aria-label="${label}"]`);
        expect(print.text()).toBe('Imprimir');
        expect(print.element.parentElement?.textContent).toContain('Descargar documento');
        expect(wrapper.find('[aria-label="Imprimir resolución N.º 5"]').exists()).toBe(false);
        await print.trigger('click');

        const document = wrapper.getComponent(ExpedienteDocument);
        expect(document.props('mode')).toBe('print');
        expect(document.props('title')).toBe(label);
        expect(document.props('filename')).toBe(file);
        await document.props('source')?.();
        expect(mocks.getResolucionPdf).toHaveBeenCalledExactlyOnceWith(7, id);
    });
});
