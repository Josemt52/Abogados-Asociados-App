import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PanelAdmin from '../PanelAdmin.vue';
import type { AdminImportItem, AdminImportList } from '@/api';

const mocks = vi.hoisted(() => ({ list: vi.fn(), delete: vi.fn(), getConfiguration: vi.fn(), success: vi.fn() }));
vi.mock('@/api', () => ({ adminCargasMasivasAPI: mocks }));
vi.mock('@/composables/useToast', () => ({ useToast: () => ({ success: mocks.success, error: vi.fn() }) }));

const item = (id = 1, estado: AdminImportItem['estado'] = 'pendiente'): AdminImportItem => ({
    id, estado, nombre: `documento-${id}.docx`, nombre_descarga: `documento-${id}.docx`,
    extension: 'docx', tamano: 100, motivo: 'numero_no_detectado', confianza: 0.05,
    metodo_extraccion: null, datos: null, error: null, es_duplicado: false,
    expediente: null, lote: null, procesado_at: null, created_at: null,
});
const response = (data: AdminImportItem[], page = 1, lastPage = 1, total = data.length): AdminImportList => ({
    resumen: { pendientes: total, revision: 0, errores: 0 },
    items: { data, current_page: page, last_page: lastPage, total },
});
const wrappers: ReturnType<typeof mount>[] = [];
const setup = async () => {
    const wrapper = mount(PanelAdmin, { global: { stubs: { Teleport: true } } });
    wrappers.push(wrapper);
    await flushPromises();
    return wrapper;
};
beforeEach(() => {
    vi.resetAllMocks();
    mocks.list.mockResolvedValue(response([item()]));
    mocks.getConfiguration.mockResolvedValue({ registro_automatico: true, confianza_minima: 0.65 });
    mocks.delete.mockResolvedValue({ message: 'El documento fue eliminado correctamente.' });
});
afterEach(() => wrappers.splice(0).forEach(wrapper => wrapper.unmount()));

describe('Eliminar documentos pendientes', () => {
    it('pide confirmación e identifica el archivo; cancelar conserva el documento', async () => {
        const wrapper = await setup();
        await wrapper.get('button[aria-label="Eliminar documento documento-1.docx"]').trigger('click');
        expect(wrapper.get('[role="dialog"]').text()).toContain('documento-1.docx');
        expect(wrapper.get('[role="dialog"]').text()).toContain('no se puede deshacer');
        expect(mocks.delete).not.toHaveBeenCalled();
        await wrapper.get('[role="dialog"]').findAll('button').find(button => button.text() === 'Cancelar')!.trigger('click');
        expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
        expect(wrapper.text()).toContain('documento-1.docx');
    });

    it('elimina una sola vez y actualiza lista y contadores al confirmar', async () => {
        const wrapper = await setup();
        let finish!: (result: { message: string }) => void;
        mocks.delete.mockReturnValue(new Promise(resolve => { finish = resolve; }));
        mocks.list.mockResolvedValue(response([]));
        await wrapper.get('button[aria-label="Eliminar documento documento-1.docx"]').trigger('click');
        const confirm = wrapper.get('[role="dialog"]').findAll('button').find(button => button.text() === 'Eliminar documento')!;
        await confirm.trigger('click');
        await confirm.trigger('click');
        expect(mocks.delete).toHaveBeenCalledExactlyOnceWith(1);
        expect(wrapper.get('[role="dialog"] button[aria-disabled="true"]').attributes('disabled')).toBeDefined();
        finish({ message: 'El documento fue eliminado correctamente.' });
        await flushPromises();
        expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
        expect(wrapper.text()).toContain('0 documentos');
        expect(wrapper.text()).not.toContain('documento-1.docx');
    });

    it('conserva el diálogo y permite reintentar si falla la eliminación', async () => {
        mocks.delete.mockRejectedValue(new Error('almacenamiento no disponible'));
        const wrapper = await setup();
        await wrapper.get('button[aria-label="Eliminar documento documento-1.docx"]').trigger('click');
        const confirm = wrapper.get('[role="dialog"]').findAll('button').find(button => button.text() === 'Eliminar documento')!;
        await confirm.trigger('click');
        await flushPromises();
        expect(wrapper.get('[role="dialog"]').text()).toContain('documento-1.docx');
        expect(confirm.attributes('disabled')).toBeUndefined();
        expect(mocks.success).not.toHaveBeenCalled();
    });

    it('oculta eliminar para documentos registrados', async () => {
        mocks.list.mockResolvedValue(response([item(1, 'registrado')]));
        const wrapper = await setup();
        expect(wrapper.find('button[aria-label^="Eliminar documento"]').exists()).toBe(false);
    });

    it('vuelve a la última página válida al borrar su último documento', async () => {
        mocks.list.mockResolvedValueOnce(response([item()], 1, 2, 26));
        const wrapper = await setup();
        mocks.list.mockResolvedValueOnce(response([item(26)], 2, 2, 26));
        await wrapper.findAll('button').find(button => button.text() === 'Siguiente')!.trigger('click');
        await flushPromises();
        mocks.list.mockResolvedValueOnce(response([], 2, 1, 25)).mockResolvedValueOnce(response([item()], 1, 1, 25));
        await wrapper.get('button[aria-label="Eliminar documento documento-26.docx"]').trigger('click');
        await wrapper.get('[role="dialog"]').findAll('button').find(button => button.text() === 'Eliminar documento')!.trigger('click');
        await flushPromises();
        expect(mocks.list).toHaveBeenLastCalledWith({ estado: undefined, buscar: undefined, page: 1 });
        expect(wrapper.text()).toContain('1 / 1');
        expect(wrapper.text()).toContain('25 documentos');
    });
});
