import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import { warmHlSharedWorker } from '@/api/shared-ws/hl-shared-bridge'
import App from './App.tsx'
import './index.css'

/**
 * В Tauri старый PWA Service Worker (с прошлых сборок) остаётся в профиле WebView2,
 * отдаёт закэшированный JS и index.html на URL вида `*.json` с Content-Type application/json
 * → `Unexpected token '<', "<!doctype "...`. Сносим SW/caches и перезагружаем один раз.
 */
async function clearTauriServiceWorkers(): Promise<boolean> {
  if (!('serviceWorker' in navigator)) {
    return false
  }
  const registrations = await navigator.serviceWorker.getRegistrations()
  await Promise.all(registrations.map((registration) => registration.unregister()))
  if ('caches' in window) {
    const keys = await caches.keys()
    await Promise.all(keys.map((key) => caches.delete(key)))
  }
  return registrations.length > 0
}

async function bootstrap(): Promise<void> {
  if (import.meta.env.VITE_TAURI === '1') {
    const hadServiceWorker = await clearTauriServiceWorkers()
    if (hadServiceWorker) {
      window.location.reload()
      return
    }
  } else {
    registerSW({ immediate: true })
  }

  // Единая очередь HL /info на все вкладки (rate-limit).
  warmHlSharedWorker()

  // Без StrictMode: TradingView widget.remove()+new widget() на каждом double-mount в dev.
  createRoot(document.getElementById('root')!).render(<App />)
}

void bootstrap()
