import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, type ProxyOptions } from 'vite'
import path from 'node:path'

const API_PATHS = [
  '/audit', '/auth', '/chat', '/consent', '/dashboard', '/emotion', '/health',
  '/journal', '/memory', '/notifications', '/privacy', '/push', '/realtime',
  '/reminders', '/therapists', '/users', '/wellness',
]

const apiProxy: ProxyOptions = {
  target: 'http://127.0.0.1:8000',
  // Pages share these names (/chat, /journal). Opening or reloading one asks
  // for HTML and must get the app, not the API's reply.
  bypass: (request) => (request.headers.accept?.includes('text/html') ? '/index.html' : undefined),
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  server: {
    port: 5173,
    proxy: Object.fromEntries(API_PATHS.map((path) => [path, apiProxy])),
  },
})
