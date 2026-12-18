import { invoke } from '@tauri-apps/api/core'
import { hasTauriWindowIpc } from '@/tauri/scalp-twap-overlay-window'

/**
 * Собирает HashRouter-путь для layout-файла.
 */
export function normalizeReportedWindowPath(pathname: string, search: string): string {
  const path = `${pathname}${search}`.trim()
  return path || '/'
}

/**
 * Сообщает Rust текущий HashRouter-путь окна для restore после рестарта.
 */
export async function reportTauriWindowRoute(pathWithSearch: string): Promise<void> {
  if (!hasTauriWindowIpc()) {
    return
  }
  try {
    await invoke('report_window_route', {
      args: { path: pathWithSearch || '/' },
    })
  } catch {
    // окно могло ещё не быть готово
  }
}

/**
 * Сохранённый HashRouter-путь главного окна.
 */
export async function getSavedTauriMainRoute(): Promise<string | null> {
  if (!hasTauriWindowIpc()) {
    return null
  }
  try {
    return await invoke<string | null>('get_saved_main_route')
  } catch {
    return null
  }
}

/**
 * Поднимает сохранённые TWAP-оверлеи после загрузки главного окна.
 */
export async function restoreSavedTauriTwapOverlays(): Promise<void> {
  if (!hasTauriWindowIpc()) {
    return
  }
  try {
    await invoke('restore_saved_twap_overlays')
  } catch {
    // ignore
  }
}

/**
 * Снимает текущие координаты и размер окна в layout-файл.
 */
export async function persistTauriWindowLayout(): Promise<void> {
  if (!hasTauriWindowIpc()) {
    return
  }
  try {
    await invoke('persist_window_layout')
  } catch {
    // ignore
  }
}
