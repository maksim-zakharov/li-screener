import path from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { createAppVersionPlugin } from './vite-plugin-app-version.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

/** База: GitHub Pages по умолчанию, для Tauri передаём VITE_BASE=/. */
const isTauri = Boolean(
  process.env.VITE_TAURI === '1' ||
    process.env.TAURI_ENV_PLATFORM ||
    process.env.TAURI_PLATFORM,
)
const BASE = process.env.VITE_BASE || (isTauri ? '/' : '/li-screener/')
const appBuildId = new Date().toISOString()
console.log(`[vite] app buildId: ${appBuildId}`)

// https://vite.dev/config/
export default defineConfig({
  base: BASE,
  define: {
    __APP_BUILD_ID__: JSON.stringify(appBuildId),
  },
  plugins: [
    createAppVersionPlugin(appBuildId, BASE),
    react(),
    tailwindcss(),
    /** PWA только для браузера/GH Pages. В Tauri SW ломает API (index.html как JSON). */
    !isTauri &&
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: false,
        includeAssets: ['favicon.svg', 'icons.svg', 'pwa-180.png', 'pwa-192.png', 'pwa-512.png'],
        manifest: {
          name: 'LI Screener',
          short_name: 'LI Screener',
          description: 'Графики и арбитражи MOEX через Alor',
          lang: 'ru',
          theme_color: '#131317',
          background_color: '#131317',
          display: 'standalone',
          orientation: 'any',
          start_url: BASE,
          scope: BASE,
          id: BASE,
          icons: [
            {
              src: 'pwa-192.png',
              sizes: '192x192',
              type: 'image/png',
            },
            {
              src: 'pwa-512.png',
              sizes: '512x512',
              type: 'image/png',
            },
            {
              src: 'pwa-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          /** Не прекэшировать огромную charting library целиком. */
          globPatterns: ['**/*.{js,css,html,ico,svg,woff2,ttf,png,webp,webmanifest}'],
          globIgnores: [
            '**/charting_library/**',
            '**/assets/charting_library/**',
            '**/version.json',
          ],
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          navigateFallback: `${BASE}index.html`,
          navigateFallbackDenylist: [/^\/api/, /^\/oi-api/, /\/assets\/charting_library\//],
          runtimeCaching: [
            {
              urlPattern: ({ url }) => url.pathname.includes('/charting_library/'),
              handler: 'CacheFirst',
              options: {
                cacheName: 'charting-library',
                expiration: {
                  maxEntries: 300,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: ({ url }) =>
                url.hostname === 'iss.moex.com' || url.pathname.startsWith('/moex-iss'),
              handler: 'NetworkFirst',
              options: {
                cacheName: 'moex-iss',
                networkTimeoutSeconds: 8,
                expiration: {
                  maxEntries: 64,
                  maxAgeSeconds: 60 * 5,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
  ].filter(Boolean),
  resolve: {
    /** file:../react-bybit-uikit иначе резолвит свой React 18 рядом с React 19 приложения. */
    dedupe: ['react', 'react-dom'],
    alias: {
      '@': path.resolve(__dirname, './src'),
      react: path.resolve(__dirname, './node_modules/react'),
      'react-dom': path.resolve(__dirname, './node_modules/react-dom'),
      // Browser polyfill for Node `ws` — alor-api subscriptions
      ws: path.resolve(__dirname, './src/alias/ws.js'),
      'react-i18next': path.resolve(__dirname, './src/alias/react-i18next-stub.ts'),
      'react-resizable-panels': path.resolve(__dirname, './src/alias/empty-module.ts'),
      '@tanstack/react-query': path.resolve(__dirname, './src/alias/empty-module.ts'),
      '@storybook/react-vite': path.resolve(__dirname, './src/alias/empty-module.ts'),
      'storybook/test': path.resolve(__dirname, './src/alias/empty-module.ts'),
      ...(isTauri
        ? {
            'virtual:pwa-register': path.resolve(__dirname, './src/alias/pwa-register-stub.ts'),
          }
        : {}),
    },
  },
  server: {
    /**
     * file:../react-bybit-uikit лежит вне корня приложения.
     * Без allow Vite отдаёт @fs-шрифты кита с 403.
     */
    fs: {
      allow: [
        __dirname,
        path.resolve(__dirname, '../react-bybit-uikit'),
        path.resolve(__dirname, '../scalp-libs'),
      ],
    },
    proxy: {
      /** MOEX ISS — ГО FORTS / swaprates без CORS в dev */
      '/moex-iss': {
        target: 'https://iss.moex.com',
        changeOrigin: true,
        secure: false,
        rewrite: (p) => p.replace(/^\/moex-iss/, ''),
      },
      /** ЦБ РФ KeyRateXML — ставка для fair SI/USDRUBF */
      '/cbr-api': {
        target: 'https://www.cbr.ru',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/cbr-api/, ''),
      },
      /** ЦБ USD/RUB daily_json — объём crypto/forex ног в ₽ */
      '/cbr-xml-daily': {
        target: 'https://www.cbr-xml-daily.ru',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/cbr-xml-daily/, ''),
      },
      /** NY Fed EFFR/SOFR — ставка USD для fair SI/USDRUBF */
      '/nyfed-api': {
        target: 'https://markets.newyorkfed.org',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/nyfed-api/, ''),
      },
      /** China Money LPR 1Y — ставка CNY для fair CNY/CNYRUBF */
      '/chinamoney-api': {
        target: 'https://www.chinamoney.com.cn',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/chinamoney-api/, ''),
      },
      /** MOEX AlgoPack FUTOI/OI без CORS в dev */
      '/oi-api': {
        target: 'https://apim.moex.com',
        changeOrigin: true,
        secure: false,
        rewrite: (p) => p.replace(/^\/oi-api/, ''),
      },
      /** alor-server REST (TWAP/sizes) */
      '/alor': {
        target: 'https://crypto-spreads.com',
        changeOrigin: true,
        secure: true,
      },
      /** Engine.IO path для /alor-moex-ws */
      '/forex-alor': {
        target: 'https://crypto-spreads.com',
        changeOrigin: true,
        ws: true,
        secure: true,
      },
      /** Hyperliquid public /info (TradeFi HL) */
      '/hyperliquid-api': {
        target: 'https://api.hyperliquid.xyz',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/hyperliquid-api/, ''),
      },
      /** Binance USDT-M fapi (TradeFi BN) */
      '/binance-fapi': {
        target: 'https://fapi.binance.com',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/binance-fapi/, ''),
      },
      /** Aster USDT-M fapi (Binance-совместимый) */
      '/aster-fapi': {
        target: 'https://fapi.asterdex.com',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/aster-fapi/, ''),
      },
      /** EdgeX Quote API v2 (PerpDex) */
      '/edgex-api': {
        target: 'https://edgex-prod-v2.edgex.exchange',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/edgex-api/, ''),
      },
      /** Bybit v5 public */
      '/bybit-v5': {
        target: 'https://api.bybit.com',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/bybit-v5/, ''),
      },
      /** Gate.io REST */
      '/gate-api': {
        target: 'https://api.gateio.ws',
        changeOrigin: true,
        secure: true,
        rewrite: (p) => p.replace(/^\/gate-api/, ''),
      },
    },
  },
})
