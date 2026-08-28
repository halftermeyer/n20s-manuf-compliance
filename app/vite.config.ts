import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The n20s sidecar (deployment-mode = server) is proxied here so the browser can
// reach it without CORS. Harmless when running in plugin mode.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/n20s': {
        target: process.env.VITE_N20S_SERVER_URL || 'http://127.0.0.1:7475',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/n20s/, ''),
      },
    },
  },
})
