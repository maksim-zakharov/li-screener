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

/** Параметры пользователя Алор для userParams / setUserID. */
export interface AlorMetrikaUser {
  /** ФИО из Alor clientInfo.getUserInfo */
  fullName: string
  /** clientId Алор (для setUserID) */
  clientId?: number | string
}

/**
 * Отправляет ФИО пользователя Алор в Яндекс.Метрику (userParams + setUserID).
 * Повторяет попытки, пока `ym` не загрузится. В Tauri не шлём.
 */
export function sendAlorUserToYandexMetrika(user: AlorMetrikaUser, retries = 5): void {
  if (isTauriShell()) return
  const fullName = user.fullName?.trim()
  if (!fullName) return

  const trySend = (attempt: number) => {
    if (typeof window.ym === 'function') {
      try {
        if (user.clientId != null && String(user.clientId).length > 0) {
          window.ym(YANDEX_METRIKA_ID, 'setUserID', String(user.clientId))
        }
        window.ym(YANDEX_METRIKA_ID, 'userParams', {
          alor_fio: fullName,
        })
      } catch {
        if (attempt < retries) {
          window.setTimeout(() => trySend(attempt + 1), 500)
        }
      }
      return
    }
    if (attempt < retries) {
      window.setTimeout(() => trySend(attempt + 1), 500)
    }
  }

  trySend(0)
}
