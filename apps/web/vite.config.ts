import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url))

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@config': path('../../config'), '@': path('./src') } },
  server: { host: '127.0.0.1', port: 5173, strictPort: true, fs: { allow: [path('../..')] } },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
  build: {
    target: 'es2023',
    chunkSizeWarningLimit: 1400,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return
          if (/[\\/](three|three-stdlib|postprocessing|n8ao)[\\/]/.test(id)) return 'three'
          if (/[\\/](@react-three|its-fine|maath|camera-controls)[\\/]/.test(id)) return 'r3f'
          if (/[\\/](recharts|d3-|victory-vendor)/.test(id)) return 'charts'
        },
      },
    },
  },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
})
