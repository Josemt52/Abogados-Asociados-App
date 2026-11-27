import { defineConfig } from 'vite';
import laravel from 'laravel-vite-plugin';
import vue from '@vitejs/plugin-vue';
import { viteStaticCopy } from 'vite-plugin-static-copy';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
    plugins: [
        laravel({
            input: ['resources/js/main.ts'],
            refresh: true,
        }),
        vue(),
        viteStaticCopy({
            targets: ['cmaps', 'iccs', 'standard_fonts', 'wasm'].map(directory => ({
                src: `node_modules/pdfjs-dist/${directory}`,
                dest: 'pdfjs',
                rename: { stripBase: 2 },
            })),
        }),
    ],
    resolve: {
        alias: {
            '@': fileURLToPath(new URL('./resources/js', import.meta.url)),
        },
    },
});
