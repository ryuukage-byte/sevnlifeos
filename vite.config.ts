import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'SevnSoul Life OS', short_name: 'SevnLife', lang: 'id',
        description: 'Setiap hari selembar kain.',
        theme_color: '#2B3A55', background_color: '#DFE8EA', display: 'standalone',
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg}'], maximumFileSizeToCacheInBytes: 4_000_000,
        // Potongan fon yang pernah dipakai tetap ada saat luring; semuanya terlalu banyak untuk diunduh di muka.
        runtimeCaching: [{ urlPattern: /\.woff2?$/, handler: 'CacheFirst', options: { cacheName: 'workbox-fon', expiration: { maxEntries: 400 } } }],
      },
    }),
  ],
  // Fon Jepang terdiri dari ratusan potongan kecil; jangan disisipkan ke CSS.
  build: { assetsInlineLimit: 0 },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
})
