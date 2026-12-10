import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// Vite doesn't run the Vercel functions in api/, so in dev the site reads the live API.
// Set API_PROXY to point it somewhere else (for example a `vercel dev` server).
const api = process.env.API_PROXY ?? 'https://rug-radar-murex.vercel.app'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { proxy: { '/api': { target: api, changeOrigin: true } } },
})
