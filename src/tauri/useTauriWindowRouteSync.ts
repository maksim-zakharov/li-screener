import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { hasTauriWindowIpc } from '@/tauri/scalp-twap-overlay-window'
import {
  getSavedTauriMainRoute,
  normalizeReportedWindowPath,
  reportTauriWindowRoute,
  restoreSavedTauriTwapOverlays,
} from '@/tauri/tauri-window-layout'

/**
 * Синхронизирует location SPA с layout-файлом Tauri (restore окон).
 * Сначала поднимает сохранённый маршрут main, иначе первый `/` затрёт path.
 */
export function useTauriWindowRouteSync(): void {
  const location = useLocation()
  const navigate = useNavigate()
  const [ready, setReady] = useState(!hasTauriWindowIpc())

  useEffect(() => {
    if (!hasTauriWindowIpc()) {
      return
    }
    let cancelled = false
    const restore = async () => {
      const isOverlay = location.pathname.startsWith('/scalp-twap')
      if (!isOverlay) {
        const saved = await getSavedTauriMainRoute()
        const current = normalizeReportedWindowPath(location.pathname, location.search)
        if (!cancelled && saved && (current === '/' || current === '')) {
          navigate(saved, { replace: true })
        }
        if (!cancelled) {
          void restoreSavedTauriTwapOverlays()
        }
      }
      if (!cancelled) {
        setReady(true)
      }
    }
    void restore()
    return () => {
      cancelled = true
    }
    // Только старт окна.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!ready) {
      return
    }
    void reportTauriWindowRoute(normalizeReportedWindowPath(location.pathname, location.search))
  }, [ready, location.pathname, location.search])
}
