import { isTauriShell } from '@/tauri/is-tauri-shell'

/** ID счётчика Яндекс.Метрики (LI Screener). */
export const YANDEX_METRIKA_ID = 115021487

declare global {
  interface Window {
    /** Яндекс.Метрика */
    ym?: (counterId: number, method: string, ...args: unknown[]) => void
  }
}

/**
 * Hit SPA-перехода (HashRouter). В Tauri не шлём.
 */
export function trackYandexMetrikaHit(url: string = window.location.href): void {
  if (isTauriShell()) return
  if (typeof window.ym !== 'function') return
  window.ym(YANDEX_METRIKA_ID, 'hit', url, {
    title: document.title,
    referer: document.referrer,
  })
}
