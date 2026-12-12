import { isTauriShell } from '@/tauri/is-tauri-shell'

/**
 * Страница Replay: только Tauri (не web/PWA).
 */
export function isReplayPageEnabled(): boolean {
  return isTauriShell()
}
