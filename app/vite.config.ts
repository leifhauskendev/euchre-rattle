import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'

// One self-contained index.html, so the game can be opened or hosted anywhere.
export default defineConfig({
  plugins: [react(), viteSingleFile()],
  // Readable output, so the published page can be read and edited.
  build: { minify: false },
})
