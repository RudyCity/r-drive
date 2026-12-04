import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Tauri menyajikan dist/ lewat WebView2, jadi aset harus relatif.
// Port 5173 dipakai devUrl di src-tauri/tauri.conf.json.
export default defineConfig({
  plugins: [react()],
  base: './',
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
  },
})
