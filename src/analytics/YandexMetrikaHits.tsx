import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { trackYandexMetrikaHit } from '@/analytics/yandex-metrika'
import { isTauriShell } from '@/tauri/is-tauri-shell'

/**
 * SPA hit в Яндекс.Метрику при смене hash-роута.
 */
export function YandexMetrikaHits() {
  const location = useLocation()

  useEffect(() => {
    if (isTauriShell()) return
    trackYandexMetrikaHit(`${window.location.origin}${window.location.pathname}${window.location.search}${window.location.hash}`)
  }, [location.pathname, location.search, location.hash])

  return null
}
