import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ExpedienteDocument from '@/components/ExpedienteDocument.vue';
import type { Expediente } from '@/api';

const mocks = vi.hoisted(() => ({
    generatePdf: vi.fn(), downloadFile: vi.fn(), validPdf: vi.fn(),
    createObjectURL: vi.fn(), revokeObjectURL: vi.fn(),
}));
vi.mock('@/api', () => ({ expedientesAPI: mocks }));
vi.mock('@/utils/pdf', async (importOriginal) => ({
    ...await importOriginal<typeof import('@/utils/pdf')>(),
    isValidPdfBlob: mocks.validPdf,
}));
const expediente: Expediente = {
    id: 7, numero: '001-2026', archivo: true, nombre_archivo: 'original.pdf',
    materia: null, juzgado: null, especialista: null, tercero: null,
    demandante: null, demandado: null, estado: null, ultima_resolucion: null,
    created_at: '', updated_at: '',
};
const wrappers: ReturnType<typeof mount>[] = [];
const setup = (mode: 'view' | 'print' = 'print') => {
    const wrapper = mount(ExpedienteDocument, {
        props: { expediente, mode },
        global: { stubs: {
            Modal: { template: '<div><slot /></div>' },
            PrintWorkspace: { props: ['file', 'filename'], template: '<section data-print-workspace>{{ filename }}</section>' },
        } },
    });
    wrappers.push(wrapper);
    return wrapper;
};
beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('URL', { createObjectURL: mocks.createObjectURL, revokeObjectURL: mocks.revokeObjectURL });
    mocks.generatePdf.mockResolvedValue(new Blob(['prepared PDF'], { type: 'application/pdf' }));
    mocks.validPdf.mockResolvedValue(true);
    mocks.createObjectURL.mockReturnValue('blob:prepared-print-copy');
});
afterEach(() => {
    wrappers.splice(0).forEach(wrapper => wrapper.unmount());
    vi.unstubAllGlobals();
});

describe('Copia de impresión del expediente', () => {
    it('usa el PDF preparado con cabecera en el visor y permite abrir la preparación de impresión', async () => {
        const wrapper = setup('view');
        await flushPromises();

        expect(mocks.generatePdf).toHaveBeenCalledExactlyOnceWith(7);
        expect(mocks.downloadFile).not.toHaveBeenCalled();
        expect(wrapper.get('iframe').attributes('src')).toBe('blob:prepared-print-copy');
        expect(wrapper.get('a[download]').attributes('href')).toBe('blob:prepared-print-copy');
        expect(wrapper.get('a[download]').attributes('download')).toBe('original.pdf');
        const print = wrapper.get('button');
        expect(print.attributes('disabled')).toBeDefined();
        await wrapper.get('iframe').trigger('load');
        expect(print.attributes('disabled')).toBeUndefined();
        await print.trigger('click');
        expect(wrapper.find('iframe').exists()).toBe(false);
        expect(wrapper.get('[data-print-workspace]').text()).toBe('original.pdf');
    });

    it('abre directamente la preparación propia desde Imprimir expediente', async () => {
        const wrapper = setup('print');
        await flushPromises();
        expect(mocks.generatePdf).toHaveBeenCalledExactlyOnceWith(7);
        expect(wrapper.find('iframe').exists()).toBe(false);
        expect(wrapper.get('[data-print-workspace]').text()).toBe('original.pdf');
    });

    it('permite recuperar el original si falla la preparación, sin ofrecer imprimirlo como copia con cabecera', async () => {
        mocks.generatePdf.mockRejectedValue(new Error('No se pudo preparar la cabecera'));
        mocks.downloadFile.mockResolvedValue(new Blob(['original']));
        const wrapper = setup('view');
        await flushPromises();

        expect(wrapper.get('[role="alert"]').text()).toContain('No se pudo preparar la cabecera');
        expect(wrapper.find('iframe').exists()).toBe(false);
        expect(wrapper.get('a[download]').text()).toBe('Descargar documento original');
        expect(mocks.downloadFile).toHaveBeenCalledExactlyOnceWith(7);
    });

    it('libera la copia de impresión al cerrar el visor', async () => {
        const wrapper = setup('view');
        await flushPromises();
        wrapper.unmount();
        wrappers.pop();

        expect(mocks.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:prepared-print-copy');
    });
});
