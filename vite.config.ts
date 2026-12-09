import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const root = fileURLToPath(new URL('./web', import.meta.url))

export default defineConfig({
  root,
  base: './',
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 58237,
    fs: { allow: [root, fileURLToPath(new URL('.', import.meta.url))], deny: [] },
    proxy: { '/api': 'http://127.0.0.1:47381' },
  },
  build: {
    outDir: fileURLToPath(new URL('./dist/web', import.meta.url)),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        home: fileURLToPath(new URL('./web/index.html', import.meta.url)),
        lol: fileURLToPath(new URL('./web/lol.html', import.meta.url)),
        ip: fileURLToPath(new URL('./web/ip.html', import.meta.url)),
        logs: fileURLToPath(new URL('./web/logs.html', import.meta.url)),
        notifications: fileURLToPath(new URL('./web/notifications.html', import.meta.url)),
        login: fileURLToPath(new URL('./web/login.html', import.meta.url)),
      },
    },
  },
})
