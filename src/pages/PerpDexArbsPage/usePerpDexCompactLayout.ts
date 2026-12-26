import { useEffect, useState } from 'react'
import { isPerpDexCompactLandscape, isPerpDexCompactLayout } from './perpdex-compact-layout'

/** Состояние компактного layout PerpDex. */
export interface PerpDexCompactLayoutState {
  /** Табы вместо трёх колонок */
  compact: boolean
  /** Ландшафт телефона */
  landscape: boolean
}

function readLayout(): PerpDexCompactLayoutState {
  if (typeof window === 'undefined') {
    return { compact: false, landscape: false }
  }
  const width = window.innerWidth
  const height = window.innerHeight
  return {
    compact: isPerpDexCompactLayout(width, height),
    landscape: isPerpDexCompactLandscape(width, height),
  }
}

/**
 * Компактный вид PerpDex: мобильный портрет и ландшафт новых iPhone.
 */
export function usePerpDexCompactLayout(): PerpDexCompactLayoutState {
  const [layout, setLayout] = useState<PerpDexCompactLayoutState>(readLayout)

  useEffect(() => {
    const handleResize = () => {
      setLayout(readLayout())
    }
    window.addEventListener('resize', handleResize)
    window.addEventListener('orientationchange', handleResize)
    return () => {
      window.removeEventListener('resize', handleResize)
      window.removeEventListener('orientationchange', handleResize)
    }
  }, [])

  return layout
}
