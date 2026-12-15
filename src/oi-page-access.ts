import { isTauriShell } from '@/tauri/is-tauri-shell'

/**
 * Страница ОИ (скринер): только Tauri.
 * Vite DEV без Tauri — для локальной вёрстки сетки.
 * Мобилку режет отдельно через `useIsMobile`.
 */
export function isOiPageEnabled(): boolean {
  if (isTauriShell()) {
    return true
  }
  return import.meta.env.DEV
}
