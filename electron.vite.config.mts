import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'

const shared = { '@shared': resolve('src/shared') }

/** Production pages may only run their own code. Dev needs Vite's inline scripts, so it is skipped there. */
const contentSecurityPolicy: Plugin = {
  name: 'buddy-csp',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      injectTo: 'head-prepend',
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        content:
          "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; media-src 'self' blob:",
      },
    },
  ],
}

export default defineConfig({
  main: {
    resolve: { alias: shared },
    // Everything is bundled except what loads a native binary at runtime.
    build: {
      rollupOptions: {
        input: { index: resolve('src/main/start.ts') },
        external: ['electron', 'koffi', 'sherpa-onnx-node'],
        // Beside the entry, because files find the pages and the preload script relative to themselves.
        output: { chunkFileNames: '[name]-[hash].js' },
      },
    },
  },
  preload: { resolve: { alias: shared } },
  renderer: {
    resolve: { alias: { ...shared, '@': resolve('src/renderer/src') } },
    plugins: [react(), tailwindcss(), contentSecurityPolicy],
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/renderer/index.html'),
          buddy: resolve('src/renderer/buddy.html'),
        },
      },
    },
  },
})
