import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // /api/v1 だけを Perl へ。/api/data/*.json は画面が同梱用に import するので Vite が配る
    proxy: { '/api/v1': 'http://127.0.0.1:3000' },
  },
})
