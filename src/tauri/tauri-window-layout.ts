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
