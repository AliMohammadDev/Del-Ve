import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { developmentPwaRecovery } from './dev/pwa-recovery.js'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    developmentPwaRecovery(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['del-ve.png'],
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
      },
      manifest: {
        name: 'del-ve',
        short_name: 'del-ve',
        description: 'نظام إدارة الطلبات الذكي',
        theme_color: '#4f46e5',
        background_color: '#ffffff',
        display: 'standalone',
        icons: [
          {
            src: 'del-ve.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: 'del-ve.png',
            sizes: '512x512',
            type: 'image/png'
          },
          {
            src: 'del-ve.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable'
          }
        ]
      }
    })
  ],
})
