/// <reference types="vitest/config" />
import vue from '@vitejs/plugin-vue'
import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

const oLock = JSON.parse(readFileSync('package-lock.json', 'utf8')) as { packages: Record<string, { version: string }> }
const sOrtVersion = oLock.packages['node_modules/onnxruntime-web'].version

/** The runtime is served compressed from public/ocr: keep Vite from adding the 15 MB original too. */
const dropBundledWasm = (): Plugin => ({
  name: 'drop-bundled-wasm',
  enforce: 'pre',
  transform(sCode, sId) {
    if (!sId.includes('onnxruntime-web')) return null
    return sCode.replace(/new URL\("ort-wasm-simd-threaded\.wasm",import\.meta\.url\)/g, 'new URL("about:blank")')
  },
})

// Served from https://rgbarco99.github.io/repostajes/
export default defineConfig({
  base: '/repostajes/',
  define: { __ORT_VERSION__: JSON.stringify(sOrtVersion) },
  worker: { format: 'es', plugins: () => [dropBundledWasm()] },
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  plugins: [
    vue(),
    VitePWA({
      // A new version waits until it is accepted: an open form is never reloaded under the user
      registerType: 'prompt',
      includeAssets: ['icons/favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Repostajes',
        short_name: 'Repostajes',
        description: 'Registro cifrado de repostajes y consumo del coche',
        lang: 'es',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        background_color: '#0A3A47',
        theme_color: '#0A3A47',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [{ name: 'Añadir repostaje', url: './?add', icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] }],
      },
      workbox: {
        // Data always comes from the GitHub API, never from the service worker
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        globIgnores: ['ocr/**'],
        navigateFallback: 'index.html',
        runtimeCaching: [
          {
            // List of stations: the saved copy at once, and the new one ready for the next time
            urlPattern: ({ url }) => url.pathname.endsWith('/estaciones.json'),
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'stations', cacheableResponse: { statuses: [200] } },
          },
          {
            // Photo reader (about 10 MB): downloaded once, then it works without signal at the pump
            urlPattern: ({ url }) => url.pathname.includes('/ocr/'),
            handler: 'CacheFirst',
            options: { cacheName: 'photo-reader-1', cacheableResponse: { statuses: [200] } },
          },
        ],
      },
    }),
  ],
  build: { target: 'es2022' },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
})
