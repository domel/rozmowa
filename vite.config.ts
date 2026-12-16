import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: process.env.APP_BASE ?? '/asystent-rozmowy-kwalifikacyjnej/',
  server: {
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/rozmowa_kwalifikacyjna_*.csv'] },
  },
  plugins: [react(), VitePWA({
    registerType: 'prompt',
    manifest: {
      name: 'Interview Trainer', short_name: 'Interview', lang: 'pl',
      display: 'standalone', start_url: './', scope: './',
      theme_color: '#122d28', background_color: '#f5f4ed',
      icons: [192, 512].map(size => ({ src: `icons/icon-${size}.png`, sizes: `${size}x${size}`, type: 'image/png', purpose: size === 512 ? 'any maskable' : 'any' })),
    },
    workbox: { globPatterns: ['**/*.{html,js,mjs,css,png,csv,webmanifest}'], maximumFileSizeToCacheInBytes: 12 * 1024 * 1024 },
  })],
  worker: { format: 'es' },
})
