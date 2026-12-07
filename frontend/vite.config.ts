import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The built app goes to ../web, which the Go dev server, the S3 bucket and Netlify all serve.
// `npm run dev` proxies the API and the dev bucket to `go run ./cmd/inventory dev` on :8080.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: './', // works from any folder or bucket
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  build: { outDir: '../web', emptyOutDir: true },
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:8080', '/_dev': 'http://localhost:8080' },
  },
})
