import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'

// One self-contained index.html, with the solver and its
// workers inside, so the games can be opened or hosted anywhere.
export default defineConfig({
  plugins: [react(), viteSingleFile()],
  worker: { format: 'iife' },
  // Readable output, so the published page can be read and edited.
  build: { minify: false },
})
