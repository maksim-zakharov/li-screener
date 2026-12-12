import { invoke } from '@tauri-apps/api/core'
import { isTauriShell } from '@/tauri/is-tauri-shell'

let cachedBase = ''
let inflight: Promise<string> | null = null

/**
 * Absolute origin локального Rust replay API (Tauri).
 * В WebView без Tauri — пусто (страница недоступна).
 */
export function getReplayApiBaseUrl(): string {
  if (cachedBase) return cachedBase
  const fromEnv = String(import.meta.env['VITE_REPLAY_API_URL'] ?? '').trim()
  if (fromEnv) {
    cachedBase = fromEnv.replace(/\/$/, '')
    return cachedBase
  }
  return cachedBase
}

/**
 * Подтягивает base URL из Tauri (`get_replay_api_base`).
 * Вызывать при монтировании replay-страницы.
 */
export async function ensureReplayApiBaseUrl(): Promise<string> {
  const current = getReplayApiBaseUrl()
  if (current) return current
  if (!isTauriShell()) {
    throw new Error('Replay API доступен только в Tauri')
  }
  if (!inflight) {
    inflight = invoke<string>('get_replay_api_base')
      .then((base) => {
        cachedBase = String(base ?? '').trim().replace(/\/$/, '')
        return cachedBase
      })
      .finally(() => {
        inflight = null
      })
  }
  return inflight
}
