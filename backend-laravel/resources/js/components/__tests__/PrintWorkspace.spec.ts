import { mount, type VueWrapper } from '@vue/test-utils';
import { PDFDocument, degrees } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PrintWorkspace from '@/components/print/PrintWorkspace.vue';
import { loadPdf } from '@/utils/pdf';
import { defaultPrintSettings, preparePrintCopy } from '@/utils/printDocument';
import type { PDFDocumentProxy } from 'pdfjs-dist';

vi.mock('@/utils/pdf', () => ({ loadPdf: vi.fn() }));
const blobs: Blob[] = [];
let wrapper: VueWrapper | undefined;
async function fixture() {
    const source = await PDFDocument.create();
    for (const n of [1, 2, 3]) {
        const page = source.addPage([500 + n * 10, 750]);
        page.drawText('Hoja ' + n);
    }
    return source;
}
async function setup() {
    const bytes = await (await fixture()).save();
    const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
    const view = mount(PrintWorkspace, {
        props: { file: blob, filename: 'expediente.pdf' },
        global: { stubs: { PrintPage: { props: ['sourceNumber'], template: '<span class="sheet">{{ sourceNumber }}</span>' } } },
    });
    wrapper = view;
    await vi.waitFor(() => expect(view.find('a[download]').exists()).toBe(true));
    return view;
}
beforeEach(() => {
    blobs.length = 0;
    vi.stubGlobal('URL', Object.assign(class extends URL {}, {
        createObjectURL: vi.fn((blob: Blob) => { blobs.push(blob); return 'blob:copy-' + blobs.length; }),
        revokeObjectURL: vi.fn(),
    }));
    vi.mocked(loadPdf).mockImplementation(async (bytes) => ({
        numPages: (await PDFDocument.load(bytes)).getPageCount(), loadingTask: { destroy: vi.fn() },
    } as unknown as PDFDocumentProxy));
});
afterEach(() => { wrapper?.unmount(); wrapper = undefined; vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('Preparación de impresión', () => {
    it('reutiliza la copia con membrete y usa la misma URL para vista final, descarga e impresión', async () => {
        const view = await setup();
        expect(view.findAll('.sheet').map(sheet => sheet.text())).toEqual(['1', '2', '3']);
        expect(view.get('a[download]').attributes('href')).toBe(view.get('iframe').attributes('src'));
        expect(view.get('button').attributes('disabled')).toBeDefined();
        await view.get('iframe').trigger('load');
        expect(view.get('button').attributes('disabled')).toBeUndefined();
        expect(blobs[0]).toBe(view.props('file'));
    });

    it('aplica selección y tamaño al PDF real y bloquea acciones mientras el rango es inválido', async () => {
        const view = await setup();
        await view.get('select').setValue('range');
        await view.get('input[placeholder]').setValue('5');
        expect(view.find('a[download]').exists()).toBe(false);
        expect(view.get('[role=alert]').text()).toContain('1 al 3');
        await view.get('input[placeholder]').setValue('3,1');
        await view.findAll('select')[1].setValue('letter');
        await view.findAll('select')[2].setValue('landscape');
        await vi.waitFor(() => expect(view.find('a[download]').exists()).toBe(true));
        expect(view.findAll('.sheet').map(sheet => sheet.text())).toEqual(['3', '1']);
        const copy = await PDFDocument.load(new Uint8Array(await blobs[blobs.length - 1].arrayBuffer()));
        expect(copy.getPageCount()).toBe(2);
        expect(copy.getPage(0).getSize()).toEqual({ width: 792, height: 612 });
        expect(view.get('a[download]').attributes('href')).toBe(view.get('iframe').attributes('src'));
    });

    it('mantiene la orientación visual al cambiar márgenes de una página rotada y conserva el original', async () => {
        const original = await fixture();
        original.getPage(1).setRotation(degrees(90));
        const result = await preparePrintCopy(original, {} as PDFDocumentProxy, [2], {
            ...defaultPrintSettings, marginMm: 12, numbering: true,
        }, {});
        const copy = await PDFDocument.load(new Uint8Array(await result.arrayBuffer()));
        expect(copy.getPage(0).getSize()).toEqual({ width: 750, height: 520 });
        expect(original.getPageCount()).toBe(3);
        expect(original.getPage(1).getRotation().angle).toBe(90);
    });
});
