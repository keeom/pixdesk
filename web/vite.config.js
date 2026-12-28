import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import elementsCatalog from './elementsCatalog.js'

export default defineConfig({
  plugins: [react(), elementsCatalog()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:8787',
      '/exports': 'http://127.0.0.1:8787',
    },
  },
  optimizeDeps: {
    exclude: ['@imgly/background-removal'],
  },
  build: {
    commonjsOptions: {
      transformMixedEsModules: true,
    },
  },
})
