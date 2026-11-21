import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig(({ mode }) => {
  const name = 'VITE_GEMINI_API_KEY'
  const extension = fileURLToPath(new URL('.', import.meta.url))
  const workspace = fileURLToPath(new URL('..', import.meta.url))
  const key = loadEnv(mode, extension, name)[name]?.trim() || loadEnv(mode, workspace, name)[name]?.trim() || ''
  return {
    define: { 'import.meta.env.VITE_GEMINI_API_KEY': JSON.stringify(key) },
    base: './',
    plugins: [react(), tailwindcss()],
    build: {
      rollupOptions: {
        input: { index: 'index.html', background: 'src/background.ts', widget: 'src/widget.ts' },
        output: { entryFileNames: chunk => ['background', 'widget'].includes(chunk.name) ? `${chunk.name}.js` : 'assets/[name]-[hash].js' },
      },
    },
  }
})
