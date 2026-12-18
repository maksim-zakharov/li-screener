import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { normalizeReportedWindowPath, reportTauriWindowRoute } from '@/tauri/tauri-window-layout'

/**
 * Синхронизирует location SPA с layout-файлом Tauri (restore окон).
 */
export function useTauriWindowRouteSync(): void {
  const location = useLocation()

  useEffect(() => {
    void reportTauriWindowRoute(normalizeReportedWindowPath(location.pathname, location.search))
  }, [location.pathname, location.search])
}
