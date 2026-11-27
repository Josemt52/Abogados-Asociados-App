import { degrees, PDFDocument, type PDFPage } from 'pdf-lib';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';

export const paperSizes = {
    original: 'Original',
    letter: 'Carta (216 × 279 mm)',
    oficio: 'Oficio (216 × 330 mm)',
    a4: 'A4 (210 × 297 mm)',
} as const;

export interface PrintSettings {
    paper: keyof typeof paperSizes;
    orientation: 'original' | 'portrait' | 'landscape';
    marginMm: number;
    scale: number;
    numbering: boolean;
}
export interface PageEdits {
    note: string;
    replacements: Record<number, string>;
}
export const defaultPrintSettings: PrintSettings = {
    paper: 'original', orientation: 'original', marginMm: 0, scale: 100, numbering: false,
};
export const blankPageEdits = (): PageEdits => ({ note: '', replacements: {} });

const mm = 72 / 25.4;
const dimensions = { letter: [612, 792], oficio: [612, 330 * mm], a4: [210 * mm, 297 * mm] };

function sourceGeometry(page: PDFPage) {
    const box = page.getCropBox();
    const rotation = (page.getRotation().angle % 360 + 360) % 360;
    const sideways = rotation === 90 || rotation === 270;
    return { box, rotation, width: sideways ? box.height : box.width, height: sideways ? box.width : box.height };
}

export function paperDimensions(page: PDFPage, settings: PrintSettings) {
    const source = sourceGeometry(page);
    const [w, h] = settings.paper === 'original' ? [source.width, source.height] : dimensions[settings.paper];
    const landscape = settings.orientation === 'original' ? source.width > source.height : settings.orientation === 'landscape';
    return landscape ? [Math.max(w, h), Math.min(w, h)] : [Math.min(w, h), Math.max(w, h)];
}

export async function editableFragments(page: PDFPageProxy) {
    const content = await page.getTextContent();
    return content.items.flatMap((item, index) => 'str' in item && item.str.trim() && item.width > 0
        && !content.styles[item.fontName]?.vertical ? [{ index, text: item.str }] : []);
}

function canvasPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
    return new Promise<Blob>((resolve, reject) => canvas.toBlob(
        blob => blob ? resolve(blob) : reject(new Error('No se pudo preparar la imagen de la página.')), 'image/png',
    )).then(async blob => new Uint8Array(await blob.arrayBuffer()));
}

async function correctedPage(source: PDFPageProxy, replacements: PageEdits['replacements']) {
    const original = source.getViewport({ scale: 1 });
    const scale = Math.min(2.5, 3200 / Math.max(original.width, original.height));
    const viewport = source.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('El navegador no permite editar esta página.');
    try {
        await source.render({ canvas, viewport, intent: 'print' }).promise;
        const content = await source.getTextContent();
        for (const [index, replacement] of Object.entries(replacements)) {
            const item = content.items[Number(index)] as TextItem | undefined;
            if (!item || !('str' in item)) throw new Error('El fragmento de texto ya no está disponible.');
            const [a, b, c, d, x, y] = item.transform;
            const [va, vb, vc, vd] = viewport.transform;
            const [left, baseline] = viewport.convertToViewportPoint(x, y);
            const size = Math.hypot(va * c + vc * d, vb * c + vd * d);
            const angle = Math.atan2(vb * a + vd * b, va * a + vc * b);
            const font = content.styles[item.fontName];
            const ascent = Math.max(font?.ascent || 0.85, 0.85) * size;
            const descent = Math.max(-(font?.descent || -0.2), 0.2) * size;
            const width = item.width * viewport.scale;
            context.save();
            context.translate(left, baseline);
            context.rotate(angle);
            context.fillStyle = 'white';
            context.fillRect(-0.5, -ascent, width + 1, ascent + descent);
            context.fillStyle = '#111';
            context.font = `${size}px ${font?.fontFamily || 'serif'}`;
            if (replacement) context.fillText(replacement, 0, 0, width);
            context.restore();
        }
        return await canvasPng(canvas);
    } finally { canvas.width = canvas.height = 0; }
}

async function noteImage(text: string, width: number) {
    const canvas = document.createElement('canvas');
    const scale = 2;
    canvas.width = Math.max(1, Math.ceil(width * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('El navegador no permite dibujar la nota.');
    const font = '11px Arial, sans-serif';
    context.font = font;
    const lines: string[] = [];
    for (const paragraph of text.trim().split(/\r?\n/)) {
        let line = '';
        for (const char of paragraph) {
            if (line && context.measureText(line + char).width > width - 2) {
                const space = line.lastIndexOf(' ');
                if (space > 0) { lines.push(line.slice(0, space)); line = line.slice(space + 1); }
                else { lines.push(line); line = ''; }
            }
            line += char;
        }
        lines.push(line);
    }
    const height = lines.length * 14 + 4;
    canvas.height = height * scale;
    context.scale(scale, scale);
    context.font = font;
    context.fillStyle = '#111';
    lines.forEach((line, n) => context.fillText(line, 0, n * 14 + 11));
    try { return { bytes: await canvasPng(canvas), height }; }
    finally { canvas.width = canvas.height = 0; }
}

export async function preparePrintCopy(
    original: PDFDocument, sourcePdf: PDFDocumentProxy, pages: number[], settings: PrintSettings,
    edits: Record<number, PageEdits>, signal?: AbortSignal,
): Promise<Blob> {
    if (!pages.length || !Number.isFinite(settings.marginMm) || settings.marginMm < 0 || settings.marginMm > 70) {
        throw new Error('Selecciona páginas y un margen entre 0 y 70 mm.');
    }
    const pdf = await PDFDocument.create();
    const originalPages = original.getPages();
    const sameLayout = settings.paper === 'original' && settings.orientation === 'original'
        && !settings.marginMm && settings.scale === 100 && !settings.numbering;
    const unchanged = sameLayout ? pages.filter(number => {
        const edit = edits[number];
        return !edit || (!edit.note.trim() && Object.keys(edit.replacements).length === 0);
    }) : [];
    // Copy unchanged pages together so shared fonts and images only get embedded once.
    const copies = await pdf.copyPages(original, unchanged.map(number => number - 1));
    const unchangedPages = new Map(unchanged.map((number, index) => [number, copies[index]]));
    for (const [outputIndex, number] of pages.entries()) {
        signal?.throwIfAborted();
        const copy = unchangedPages.get(number);
        if (copy) {
            pdf.addPage(copy);
            continue;
        }
        const source = originalPages[number - 1];
        const edit = edits[number];
        const corrected = !!edit && Object.keys(edit.replacements).length > 0;
        if (!source) throw new Error('La página seleccionada no existe.');
        const [width, height] = paperDimensions(source, settings);
        const margin = settings.marginMm * mm;
        const gutter = Math.max(margin, 12);
        const note = edit?.note.trim() ? await noteImage(edit.note, width - 2 * gutter) : null;
        const footerHeight = (note ? note.height + 8 : 0) + (settings.numbering ? 18 : 0);
        const bodyWidth = width - 2 * margin;
        const bodyHeight = height - 2 * margin - footerHeight;
        if (bodyHeight <= 1 || bodyWidth <= 1 || width <= 2 * gutter) {
            throw new Error(`La nota o los márgenes no dejan espacio en la página ${number}.`);
        }
        const layout = sourceGeometry(source);
        const factor = Math.min(bodyWidth / layout.width, bodyHeight / layout.height) * settings.scale / 100;
        const w = layout.width * factor;
        const h = layout.height * factor;
        const left = (width - w) / 2;
        const bottom = margin + footerHeight + (bodyHeight - h) / 2;
        const page = pdf.addPage([width, height]);
        if (corrected) {
            const image = await pdf.embedPng(await correctedPage(await sourcePdf.getPage(number), edit.replacements));
            page.drawImage(image, { x: left, y: bottom, width: w, height: h });
        } else {
            const { box, rotation } = layout;
            const embedded = await pdf.embedPage(source, { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height });
            const x = left + (rotation === 180 || rotation === 270 ? w : 0);
            const y = bottom + (rotation === 90 || rotation === 180 ? h : 0);
            page.drawPage(embedded, { x, y, xScale: factor, yScale: factor, rotate: degrees(-rotation) });
        }
        if (note) page.drawImage(await pdf.embedPng(note.bytes), {
            x: gutter, y: margin + (settings.numbering ? 18 : 2), width: width - 2 * gutter, height: note.height,
        });
        if (settings.numbering) page.drawText(`Página ${outputIndex + 1} de ${pages.length}`, { x: gutter, y: margin + 4, size: 9 });
    }
    signal?.throwIfAborted();
    return new Blob([new Uint8Array(await pdf.save())], { type: 'application/pdf' });
}
