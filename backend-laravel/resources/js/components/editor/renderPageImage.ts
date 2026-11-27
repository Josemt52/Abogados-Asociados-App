import type { PDFDocumentProxy } from 'pdfjs-dist';

const maxBytes = 5 * 1024 * 1024;

export async function renderPageImage(pdf: PDFDocumentProxy, pageNumber: number, thumbnail: boolean, signal: AbortSignal): Promise<Blob> {
    signal.throwIfAborted();
    const page = await pdf.getPage(pageNumber);
    const base = page.getViewport({ scale: 1 });
    let scale = Math.min(thumbnail ? 160 / Math.max(base.width, base.height) : 2,
        8192 / Math.max(base.width, base.height), Math.sqrt(16_000_000 / (base.width * base.height)));
    const canvas = document.createElement('canvas');
    try {
        // Shrink only pages whose encoded PNG would exceed the upload limit.
        for (let attempt = 0; attempt < 6; attempt++) {
            signal.throwIfAborted();
            const viewport = page.getViewport({ scale });
            canvas.width = Math.max(1, Math.floor(viewport.width));
            canvas.height = Math.max(1, Math.floor(viewport.height));
            const task = page.render({ canvas, viewport, background: '#fff' });
            const abort = () => task.cancel();
            signal.addEventListener('abort', abort, { once: true });
            try {
                await task.promise;
            } finally {
                signal.removeEventListener('abort', abort);
            }
            signal.throwIfAborted();
            const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
                value => value ? resolve(value) : reject(new Error('No se pudo crear la imagen de la página.')), 'image/png',
            ));
            signal.throwIfAborted();
            if (blob.size <= maxBytes) return blob;
            scale *= Math.min(0.85, Math.sqrt(maxBytes / blob.size) * 0.9);
        }
        throw new Error('La página supera el tamaño máximo de imagen (5 MiB).');
    } finally {
        canvas.width = 0;
        canvas.height = 0;
        page.cleanup();
    }
}
