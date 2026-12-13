import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  define: { __BUILD__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ')) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'],
      manifest: {
        name: 'Jornada PJ',
        short_name: 'Jornada',
        description: 'Registro de jornada e horas adicionais',
        lang: 'pt-BR',
        start_url: '/',
        display: 'standalone',
        background_color: '#f4f6f8',
        theme_color: '#1f6feb',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}', '**/inter-latin*-wght-normal-*.woff2'], navigateFallback: '/index.html', runtimeCaching: [], clientsClaim: true, skipWaiting: true, cleanupOutdatedCaches: true },
    }),
  ],
});
