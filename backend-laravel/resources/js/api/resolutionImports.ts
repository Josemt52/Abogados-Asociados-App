import api from './axios';

export interface ResolutionScope {
    expedienteId: number;
    resolucionId: number;
}

export interface ImportedPage {
    id: string;
    url: string;
    sourceDocument: string;
    pageNumber: number;
    width: number;
    height: number;
}

// randomUUID is unavailable on a LAN served over HTTP. getRandomValues also works there.
export function newImportId(): string {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export const imagePath = (scope: ResolutionScope, id: string): string =>
    `/api/expedientes/${scope.expedienteId}/resoluciones/${scope.resolucionId}/imagenes/${id}`;

const resolutionPath = (scope: ResolutionScope): string =>
    `/expedientes/${scope.expedienteId}/resoluciones/${scope.resolucionId}`;

export async function convertWord(scope: ResolutionScope, file: File, signal: AbortSignal): Promise<Blob> {
    const form = new FormData();
    form.append('file', file);
    const { data } = await api.post<Blob>(`${resolutionPath(scope)}/importaciones/convertir`, form, {
        headers: { 'Content-Type': 'multipart/form-data' }, responseType: 'blob', signal,
    });
    return data;
}

export async function uploadPage(scope: ResolutionScope, image: Blob, sourceDocument: string, page: number, importId: string, signal: AbortSignal): Promise<ImportedPage> {
    const form = new FormData();
    form.append('file', image, `pagina-${page}.png`);
    form.append('sourceDocument', sourceDocument);
    form.append('pageNumber', String(page));
    form.append('importId', importId);
    const { data } = await api.post<ImportedPage>(`${resolutionPath(scope)}/imagenes`, form, {
        headers: { 'Content-Type': 'multipart/form-data' }, signal,
    });
    if (!data.id || data.url !== imagePath(scope, data.id) || data.pageNumber !== page) {
        throw new Error('El servidor devolvió una referencia de página inválida.');
    }
    return data;
}

export async function fetchPageImage(src: string, signal: AbortSignal): Promise<Blob> {
    if (!/^\/api\/expedientes\/[1-9]\d*\/resoluciones\/[1-9]\d*\/imagenes\/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(src)) {
        throw new Error('La referencia de la imagen no es válida.');
    }
    const { data } = await api.get<Blob>(src.slice(4), { responseType: 'blob', signal });
    return data;
}
