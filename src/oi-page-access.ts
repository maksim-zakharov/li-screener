import { isTauriShell } from '@/tauri/is-tauri-shell'

/**
 * Страница ОИ: только Tauri или Vite DEV (не prod web/PWA).
 * Мобилку режет отдельно через `useIsMobile`.
 */
export function isOiPageEnabled(): boolean {
  if (import.meta.env.DEV) {
    return true
  }
  return isTauriShell()
}
