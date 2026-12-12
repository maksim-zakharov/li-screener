import { invoke } from '@tauri-apps/api/core'
import { isTauriShell } from '@/tauri/is-tauri-shell'

let cachedBase = ''
let inflight: Promise<string> | null = null

/** Есть ли runtime IPC Tauri (не только `VITE_TAURI=1` в браузере). */
function hasTauriInvoke(): boolean {
  if (typeof window === 'undefined') return false
  const internals = (
    window as typeof window & { __TAURI_INTERNALS__?: { invoke?: unknown } }
  ).__TAURI_INTERNALS__
  return typeof internals?.invoke === 'function'
}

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
  if (!isTauriShell() || !hasTauriInvoke()) {
    throw new Error('Replay API доступен только в Tauri')
  }
  if (!inflight) {
    inflight = (async () => {
      // Сервер поднимается в setup() асинхронно — несколько попыток.
      const delaysMs = [0, 150, 400, 800, 1500]
      let lastError: unknown
      for (const delay of delaysMs) {
        if (delay > 0) {
          await new Promise((r) => setTimeout(r, delay))
        }
        try {
          const base = await invoke<string>('get_replay_api_base')
          cachedBase = String(base ?? '').trim().replace(/\/$/, '')
          if (cachedBase) return cachedBase
          lastError = new Error('Пустой replay API base')
        } catch (err) {
          lastError = err
        }
      }
      throw lastError instanceof Error
        ? lastError
        : new Error(String(lastError ?? 'Replay API недоступен'))
    })().finally(() => {
      inflight = null
    })
  }
  return inflight
}
