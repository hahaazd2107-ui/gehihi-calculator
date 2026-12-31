import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['pwa-icon.svg', 'favicon.svg'],
      manifest: {
        name: 'Gehihi Calculator',
        short_name: 'Gehihi Calc',
        description: 'Máy tính khoa học Casio fx-580VN X & bảng vẽ tọa độ 2D',
        theme_color: '#1e2126',
        background_color: '#14171c',
        display: 'standalone',
        orientation: 'any',
        lang: 'vi',
        icons: [
          {
            src: '/pwa-icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff,woff2,ttf}'],
        maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
      },
    }),
  ],
  build: {
    chunkSizeWarningLimit: 7000,
  },
});
