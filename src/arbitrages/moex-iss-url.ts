import { isTauriShell } from '@/tauri/is-tauri-shell'

const MOEX_ISS_ORIGIN = 'https://iss.moex.com'

/**
 * Client URL к ISS.
 * DEV (в т.ч. tauri:dev) → vite `/moex-iss` (без CORS localhost≠127.0.0.1).
 * Prod browser → прямой iss.moex.com.
 * Prod Tauri → тот же absolute; тело грузим через Rust `fetch_moex_iss`.
 */
export function resolveMoexIssClientUrl(pathAndQuery: string): string {
  const path = pathAndQuery.startsWith('/') ? pathAndQuery : `/${pathAndQuery}`
  if (import.meta.env.DEV) {
    return `/moex-iss${path}`
  }
  return `${MOEX_ISS_ORIGIN}${path}`
}

/**
 * Абсолютный URL iss.moex.com (для Rust-прокси).
 */
export function resolveMoexIssAbsoluteUrl(pathAndQuery: string): string {
  const path = pathAndQuery.startsWith('/') ? pathAndQuery : `/${pathAndQuery}`
  return `${MOEX_ISS_ORIGIN}${path}`
}

/**
 * GET JSON/текст с ISS: в prod Tauri — через Rust (TLS/CORS/SW), иначе fetch.
 */
export async function fetchMoexIssText(pathAndQuery: string): Promise<string> {
  const path = pathAndQuery.startsWith('/') ? pathAndQuery : `/${pathAndQuery}`
  if (isTauriShell() && !import.meta.env.DEV) {
    const { invoke } = await import('@tauri-apps/api/core')
    return invoke<string>('fetch_moex_iss', { url: resolveMoexIssAbsoluteUrl(path) })
  }
  const res = await fetch(resolveMoexIssClientUrl(path), {
    credentials: 'omit',
    mode: 'cors',
  })
  if (!res.ok) {
    throw new Error(`MOEX ISS HTTP ${res.status}`)
  }
  return res.text()
}

/**
 * GET + JSON.parse с ISS.
 */
export async function fetchMoexIssJson<T>(pathAndQuery: string): Promise<T> {
  const text = await fetchMoexIssText(pathAndQuery)
  try {
    return JSON.parse(text) as T
  } catch {
    const preview = text.trim().slice(0, 80)
    throw new Error(
      `MOEX ISS: ответ не JSON${preview ? ` (начало: ${preview.replace(/\s+/g, ' ')})` : ''}`,
    )
  }
}
