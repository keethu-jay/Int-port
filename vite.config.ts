import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import type { IncomingMessage, ServerResponse } from 'node:http'

// Mirrors the headers in vercel.json: the audiobook tool needs them to use several CPU cores.
function headers(req: IncomingMessage, res: ServerResponse, next: () => void) {
  if (req.url?.startsWith('/published/audiobook')) {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless')
  } else if (req.headers['sec-fetch-dest'] === 'worker') {
    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless')
  }
  next()
}

const isolation: Plugin = {
  name: 'audiobook-isolation',
  configureServer: (server) => void server.middlewares.use(headers),
  configurePreviewServer: (server) => void server.middlewares.use(headers),
}

export default defineConfig({
  plugins: [react(), isolation],
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['pocket-tts-onnx', 'onnxruntime-web'] },
})
