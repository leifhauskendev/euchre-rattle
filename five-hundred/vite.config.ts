import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'

// One self-contained index.html, with the solver and its workers inside.
export default defineConfig({
  plugins: [react(), viteSingleFile()],
  worker: { format: 'iife' },
  build: { minify: false },
})
