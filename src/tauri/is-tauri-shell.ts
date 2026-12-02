/**
 * Runtime-детект оболочки Tauri (WebView / portable gateway).
 * Для сетевых путей OI надёжнее `VITE_TAURI=1` (см. oi-service).
 */
export function isTauriShell(): boolean {
  if (typeof window === 'undefined') {
    return false
  }
  const w = window as Window & { __TAURI_INTERNALS__?: unknown; __TAURI__?: unknown }
  if (w.__TAURI_INTERNALS__ != null || w.__TAURI__ != null) {
    return true
  }
  if (typeof navigator !== 'undefined' && /\bTauri\b/i.test(navigator.userAgent)) {
    return true
  }
  return import.meta.env.VITE_TAURI === '1'
}
