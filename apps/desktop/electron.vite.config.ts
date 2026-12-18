import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

// Only the packaged pages get the strict policy: the dev server needs inline scripts.
const csp: Plugin = {
  name: 'gauge-csp',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:" },
      injectTo: 'head-prepend'
    }
  ]
}

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/main/index.ts'), 'addon-host': resolve(__dirname, 'src/main/addon-host.ts'), 'logs-worker': resolve(__dirname, 'src/main/logs-worker.ts') }
      }
    }
  },
  preload: {
    // a sandboxed preload has to be CommonJS
    build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } }
  },
  renderer: {
    plugins: [react(), csp],
    build: {
      rollupOptions: {
        input: {
          mascot: resolve(__dirname, 'src/renderer/mascot.html'),
          panel: resolve(__dirname, 'src/renderer/panel.html')
        }
      }
    }
  }
})
