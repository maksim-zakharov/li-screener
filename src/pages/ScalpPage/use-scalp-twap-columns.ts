import { useCallback, useEffect, useState } from 'react'
import {
  readScalpTwapColumnVisibility,
  SCALP_TWAP_COLUMNS_CHANGE_EVENT,
  SCALP_TWAP_COLUMNS_STORAGE_KEY,
  writeScalpTwapColumnVisibility,
  type ScalpTwapColumnVisibility,
} from '@/pages/ScalpPage/scalp-twap-columns'

/**
 * Колонки таблицы TWAP: чтение, сохранение и синхронизация между окнами.
 */
export function useScalpTwapColumns(): {
  columns: ScalpTwapColumnVisibility
  setColumns: (next: ScalpTwapColumnVisibility) => void
} {
  const [columns, setColumnsState] = useState<ScalpTwapColumnVisibility>(() =>
    readScalpTwapColumnVisibility(),
  )

  useEffect(() => {
    const sync = () => setColumnsState(readScalpTwapColumnVisibility())
    const onStorage = (event: StorageEvent) => {
      if (event.key == null || event.key === SCALP_TWAP_COLUMNS_STORAGE_KEY) sync()
    }
    window.addEventListener(SCALP_TWAP_COLUMNS_CHANGE_EVENT, sync)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(SCALP_TWAP_COLUMNS_CHANGE_EVENT, sync)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  const setColumns = useCallback((next: ScalpTwapColumnVisibility) => {
    setColumnsState(writeScalpTwapColumnVisibility(next))
  }, [])

  return { columns, setColumns }
}
