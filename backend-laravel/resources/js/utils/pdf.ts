import type { PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d];

export const isValidPdfBlob = async (blob: Blob): Promise<boolean> => {
    const mimeType = blob.type.toLowerCase().split(';', 1)[0].trim();

    if (mimeType !== 'application/pdf' || blob.size < PDF_SIGNATURE.length) {
        return false;
    }

    const signature = new Uint8Array(
        await blob.slice(0, PDF_SIGNATURE.length).arrayBuffer(),
    );

    return PDF_SIGNATURE.every((byte, index) => signature[index] === byte);
};

export const pdfFilename = (filename: string | null | undefined, fallback: string): string => {
    const source = filename?.trim() || fallback;
    return /\.[^.]+$/.test(source) ? source.replace(/\.[^.]+$/, '.pdf') : `${source}.pdf`;
};

export async function loadPdf(data: Uint8Array, signal?: AbortSignal): Promise<PDFDocumentProxy> {
    const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist');
    signal?.throwIfAborted();
    GlobalWorkerOptions.workerSrc = workerUrl;
    const assets = new URL(`${import.meta.env.BASE_URL}pdfjs/`, import.meta.url).href;
    const task = getDocument({
        data,
        cMapUrl: assets + 'cmaps/',
        standardFontDataUrl: assets + 'standard_fonts/',
        iccUrl: assets + 'iccs/',
        wasmUrl: assets + 'wasm/',
    });
    let abort: (() => void) | undefined;
    try {
        if (!signal) return await task.promise;
        const cancelled = new Promise<never>((_, reject) => {
            abort = () => reject(signal.reason);
            signal.addEventListener('abort', abort, { once: true });
        });
        return await Promise.race([task.promise, cancelled]);
    } catch (error) {
        await task.destroy();
        signal?.throwIfAborted();
        throw error;
    } finally {
        if (abort) signal?.removeEventListener('abort', abort);
    }
}
