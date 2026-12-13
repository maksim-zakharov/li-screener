/**
 * cTrader OAuth в Tauri: статус сессии, логин и выход.
 */
import { invoke } from '@tauri-apps/api/core'
import { isTauriShell } from '@/tauri/is-tauri-shell'

/** Статус Open API / OAuth-сессии. */
export interface CtraderAuthStatus {
  /** Подключены к Open API и account auth ок */
  ready: boolean
  /** Есть сохранённая OAuth-сессия — показывать «Выйти» */
  loggedIn: boolean
  /** Выбранный ctidTraderAccountId */
  accountId: number | null
  /** Путь к session file */
  sessionPath: string
  /** Текст ошибки, если есть */
  error: string | null
}

/**
 * Доступна ли команда OAuth (только Tauri shell).
 */
export function isCtraderAuthAvailable(): boolean {
  return isTauriShell()
}

/**
 * Текущий статус hub / сессии.
 */
export async function getCtraderAuthStatus(): Promise<CtraderAuthStatus> {
  return invoke<CtraderAuthStatus>('ctrader_auth_status')
}

/**
 * Открывает браузер для OAuth, ждёт callback, пишет session file.
 */
export async function startCtraderOauthLogin(): Promise<CtraderAuthStatus> {
  return invoke<CtraderAuthStatus>('ctrader_oauth_login')
}

/**
 * Выход: удаляет session и отключает hub.
 */
export async function startCtraderOauthLogout(): Promise<CtraderAuthStatus> {
  return invoke<CtraderAuthStatus>('ctrader_oauth_logout')
}
