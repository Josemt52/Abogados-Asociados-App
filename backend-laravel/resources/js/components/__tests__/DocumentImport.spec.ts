import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { EditorContent } from '@tiptap/vue-3';
import type { Editor } from '@tiptap/core';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import RichTextEditor from '@/components/RichTextEditor.vue';
import { loadPdf } from '@/utils/pdf';
import { renderPageImage } from '@/components/editor/renderPageImage';
import { convertWord, fetchPageImage, uploadPage } from '@/api/resolutionImports';

vi.mock('@/utils/pdf', () => ({ loadPdf: vi.fn() }));
vi.mock('@/components/editor/renderPageImage', () => ({ renderPageImage: vi.fn() }));
vi.mock('@/api/resolutionImports', async (importOriginal) => ({
    ...await importOriginal<typeof import('@/api/resolutionImports')>(),
    convertWord: vi.fn(), uploadPage: vi.fn(), fetchPageImage: vi.fn(), newImportId: () => 'id-de-la-importacion',
}));

const scope = { expedienteId: 2, resolucionId: 7 };
const document = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'AntesDespués' }] }] };
const png = new Blob(['png'], { type: 'image/png' });
const destroy = vi.fn(async () => {});
let wrapper: VueWrapper;
let editor: Editor;

async function mountEditor(content = document as import('@tiptap/core').JSONContent) {
    wrapper = mount(RichTextEditor, { attachTo: window.document.body, props: { modelValue: content, resolutionScope: scope } });
    await vi.waitFor(() => expect(wrapper.find('[role="textbox"]').exists()).toBe(true));
    editor = wrapper.getComponent(EditorContent).props('editor') as Editor;
}
function button(text: string): HTMLButtonElement {
    const result = Array.from(window.document.querySelectorAll<HTMLButtonElement>('button')).find(item => item.textContent?.trim() === text);
    if (!result) throw new Error('Falta el botón ' + text);
    return result;
}
async function choose(name: string) {
    const file = new File(['contenido'], name);
    Object.defineProperty(file, 'arrayBuffer', { value: async () => new Uint8Array([1]).buffer });
    button('Importar documento').click();
    const input = wrapper.get('input[type="file"]');
    Object.defineProperty(input.element, 'files', { configurable: true, value: [file] });
    await input.trigger('change');
    await flushPromises();
    return file;
}
const pages = () => editor.getJSON().content!.filter(node => node.type === 'documentPage');

beforeEach(() => {
    vi.clearAllMocks();
    if (!URL.createObjectURL) Object.defineProperty(URL, 'createObjectURL', { value: () => 'blob:test', configurable: true });
    if (!URL.revokeObjectURL) Object.defineProperty(URL, 'revokeObjectURL', { value: () => {}, configurable: true });
    vi.mocked(loadPdf).mockResolvedValue({ numPages: 30, loadingTask: { destroy } } as unknown as PDFDocumentProxy);
    vi.mocked(renderPageImage).mockResolvedValue(png);
    vi.mocked(fetchPageImage).mockResolvedValue(png);
    vi.mocked(uploadPage).mockImplementation(async (_, __, sourceDocument, pageNumber) => ({
        id: 'page-' + pageNumber, url: '/api/page/' + pageNumber, width: 1000, height: 1500, sourceDocument, pageNumber,
    }));
});
afterEach(() => {
    wrapper?.unmount();
    window.document.body.replaceChildren();
});

describe('Importar documento en la resolución', () => {
    it('copia la referencia privada sin solicitar la imagen desde HTML y limita el pegado a la misma resolución', async () => {
        const assetId = '12345678-1234-4567-89ab-123456789abc';
        const src = `/api/expedientes/2/resoluciones/7/imagenes/${assetId}`;
        const attrs = { assetId, src, sourceDocument: 'Anexo.pdf', pageNumber: 15, width: 55, align: 'left' };
        await mountEditor({ type: 'doc', content: [{ type: 'documentPage', attrs }] });
        const copied = editor.getHTML();
        expect(copied).not.toContain('<img');
        editor.commands.setContent(copied);
        expect(pages()[0].attrs).toEqual(attrs);
        editor.commands.setContent(copied.replace('/resoluciones/7/', '/resoluciones/8/'));
        expect(pages()).toHaveLength(0);
    });

    it('inserta al cursor las páginas elegidas, una por una, y conserva el tamaño y la alineación al recargar', async () => {
        await mountEditor();
        editor.commands.setTextSelection(6);
        await choose('Demanda.pdf');
        expect(window.document.body.textContent).toContain('Este documento tiene 30 páginas');
        expect(vi.mocked(renderPageImage).mock.calls.filter(call => call[2]).length).toBe(8);
        const input = window.document.querySelector<HTMLInputElement>('[placeholder="2, 5, 10-12"]')!;
        input.value = '10-12, 2, 5, 5';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await flushPromises();
        expect(window.document.body.textContent).toContain('5 páginas seleccionadas');
        button('Insertar y ajustar una a una').click();
        await flushPromises();
        expect(pages().map(node => node.attrs?.pageNumber)).toEqual([2]);
        expect(editor.state.doc.firstChild?.textContent).toBe('Antes');
        expect(editor.state.doc.lastChild?.textContent).toBe('Después');
        button('25 %').click();
        button('Derecha').click();
        button('Siguiente página').click();
        await flushPromises();
        expect(pages().map(node => node.attrs?.pageNumber)).toEqual([2, 5]);
        button('50 %').click();
        button('Izquierda').click();
        button('Aplicar este tamaño a las restantes').click();
        await flushPromises();
        expect(pages().map(node => [node.attrs?.pageNumber, node.attrs?.width, node.attrs?.align])).toEqual([
            [2, 25, 'right'], [5, 50, 'left'], [10, 50, 'left'], [11, 50, 'left'], [12, 50, 'left'],
        ]);
        const saved = editor.getJSON();
        expect(JSON.stringify(saved)).not.toMatch(/data:image|blob:/);
        wrapper.unmount();
        await mountEditor(saved);
        expect(pages()[4].attrs).toMatchObject({ pageNumber: 12, width: 50, align: 'left', sourceDocument: 'Demanda.pdf' });
    });

    it('convierte Word y permite cancelar conservando solo las páginas insertadas', async () => {
        await mountEditor();
        const converted = Object.assign(new Blob(['PDF']), { arrayBuffer: async () => new Uint8Array([2]).buffer });
        vi.mocked(convertWord).mockResolvedValue(converted);
        const file = await choose('Oficio.doc');
        expect(convertWord).toHaveBeenCalledWith(scope, file, expect.any(AbortSignal));
        expect(loadPdf).toHaveBeenCalledWith(new Uint8Array([2]), expect.any(AbortSignal));
        button('Todas las páginas').click();
        await flushPromises();
        button('Insertar y ajustar una a una').click();
        await flushPromises();
        button('Cancelar importación').click();
        await flushPromises();
        expect(pages().map(node => node.attrs?.pageNumber)).toEqual([1]);
        expect(destroy).toHaveBeenCalledOnce();
        expect(button('Importar documento')).toBeTruthy();
    });

    it('muestra el motivo de un PDF protegido y permite volver a intentar con otro archivo', async () => {
        await mountEditor();
        vi.mocked(loadPdf).mockRejectedValueOnce(Object.assign(new Error('Password'), { name: 'PasswordException' }));
        await choose('Privado.pdf');
        expect(window.document.body.textContent).toContain('El PDF está protegido');
        button('Cerrar').click();
        await flushPromises();
        expect(pages()).toHaveLength(0);
        expect(button('Importar documento')).toBeTruthy();
    });

    it('redimensiona desde una esquina, termina la última página y deja eliminar el bloque', async () => {
        await mountEditor();
        await choose('Prueba.pdf');
        window.document.querySelector<HTMLButtonElement>('[aria-label="Página 1"]')!.click();
        await flushPromises();
        button('Insertar y ajustar una a una').click();
        await flushPromises();
        const handle = wrapper.get('button.se').element as HTMLButtonElement;
        const frame = handle.parentElement!;
        vi.spyOn(frame, 'getBoundingClientRect').mockReturnValue({ width: 400, height: 600 } as DOMRect);
        vi.spyOn(frame.parentElement!, 'getBoundingClientRect').mockReturnValue({ width: 400 } as DOMRect);
        Object.defineProperty(handle, 'setPointerCapture', { value: vi.fn() });
        const pointer = (type: string, clientX: number, clientY: number) => {
            const event = new MouseEvent(type, { bubbles: true, clientX, clientY, cancelable: true });
            Object.defineProperty(event, 'pointerId', { value: 1 });
            handle.dispatchEvent(event);
        };
        pointer('pointerdown', 400, 600);
        pointer('pointermove', 300, 450);
        pointer('pointerup', 300, 450);
        expect(pages()[0].attrs?.width).toBe(75);
        button('Terminar ajuste').click();
        await flushPromises();
        button('Eliminar imagen').click();
        expect(pages()).toHaveLength(0);
    });
});
