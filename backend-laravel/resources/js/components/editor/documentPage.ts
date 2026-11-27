import { Node } from '@tiptap/core';
import { VueNodeViewRenderer } from '@tiptap/vue-3';
import { imagePath, type ResolutionScope } from '@/api/resolutionImports';
import DocumentPageView from './DocumentPageView.vue';

export type ImageAlignment = 'left' | 'center' | 'right';

export interface DocumentPageAttrs {
    assetId: string;
    src: string;
    sourceDocument: string;
    pageNumber: number;
    width: number;
    align: ImageAlignment;
}

export const DocumentPage = Node.create<{ scope?: ResolutionScope }>({
    name: 'documentPage',
    group: 'block',
    atom: true,
    draggable: true,
    addOptions() {
        return { scope: undefined };
    },
    addAttributes() {
        return {
            assetId: { default: null }, src: { default: null }, sourceDocument: { default: '' },
            pageNumber: { default: 1 }, width: { default: 100 }, align: { default: 'center' },
        };
    },
    parseHTML() {
        return [{ tag: 'figure[data-document-page]', getAttrs: element => {
            const { assetId, imagePath: src, source: sourceDocument, align } = element.dataset;
            const pageNumber = Number(element.dataset.page);
            const width = Number(element.dataset.width);
            const scope = this.options.scope;
            if (!scope || !assetId || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(assetId)
                || src !== imagePath(scope, assetId) || !sourceDocument || !Number.isSafeInteger(pageNumber)
                || pageNumber < 1 || !Number.isInteger(width) || width < 1 || width > 100
                || !align || !['left', 'center', 'right'].includes(align)) return false;
            return { assetId, src, sourceDocument, pageNumber, width, align };
        } }];
    },
    renderHTML({ node }) {
        const attrs = node.attrs as DocumentPageAttrs;
        const left = attrs.align === 'left' ? '0' : 'auto';
        const right = attrs.align === 'right' ? '0' : 'auto';
        return ['figure', {
            'data-document-page': '', 'data-asset-id': attrs.assetId, 'data-image-path': attrs.src,
            'data-source': attrs.sourceDocument,
            'data-page': attrs.pageNumber, 'data-width': attrs.width, 'data-align': attrs.align,
            style: `width:${attrs.width}%;margin-left:${left};margin-right:${right};break-inside:avoid`,
        }, ['figcaption', {}, `${attrs.sourceDocument}, página ${attrs.pageNumber}`]];
    },
    addNodeView() {
        return VueNodeViewRenderer(DocumentPageView);
    },
});
