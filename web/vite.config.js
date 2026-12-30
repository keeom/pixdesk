import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import elementsCatalog from './elementsCatalog.js'

// Keeps the Host of the page: the server compares it with the Origin to reject other websites.
const server = { target: 'http://127.0.0.1:8787', changeOrigin: false }

export default defineConfig({
  plugins: [react(), elementsCatalog()],
  server: {
    port: 5173,
    proxy: {
      '/api': server,
      '/exports': server,
      '/auth': server,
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
