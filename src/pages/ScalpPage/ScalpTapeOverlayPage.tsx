import { useEffect, useMemo, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { ScalpWidgetHeader } from '@/pages/ScalpPage/ScalpWidgetHeader'
import {
  readScalpTapeFilters,
  SCALP_TAPE_FILTERS_CHANGE_EVENT,
  SCALP_TAPE_FILTERS_STORAGE_KEY,
  writeScalpTapeFilters,
} from '@/pages/ScalpPage/scalp-tape-filters'
import { InstrumentTradesFiltersPopover } from '@/pages/TradesPage/InstrumentTradesFiltersPopover'
import { InstrumentTradesTape } from '@/pages/TradesPage/InstrumentTradesTape'
import type { TradeCardFilters } from '@/pages/TradesPage/trade-filters'
import { hasTauriWindowIpc } from '@/tauri/scalp-twap-overlay-window'
import { persistTauriWindowLayout } from '@/tauri/tauri-window-layout'

/**
 * Закрывает overlay-окно ленты.
 */
function closeScalpTapeOverlayWindow(): void {
  if (hasTauriWindowIpc()) {
    try {
      void getCurrentWindow()
        .close()
        .catch(() => undefined)
      return
    } catch {
      // fallback ниже
    }
  }
  window.close()
}

/**
 * Тащит overlay-окно за шапку виджета.
 */
function startScalpTapeOverlayDrag(event: ReactPointerEvent<HTMLElement>): void {
  if (event.button !== 0) return
  if ((event.target as HTMLElement).closest('button')) return
  if (!hasTauriWindowIpc()) return
  try {
    void getCurrentWindow()
      .startDragging()
      .catch(() => undefined)
  } catch {
    // без IPC окно не таскается
  }
}

/**
 * Отдельное окно ленты сделок: без шапки сайта, как виджет на странице.
 */
export function ScalpTapeOverlayPage() {
  const [params] = useSearchParams()
  const symbol = useMemo(() => params.get('symbol')?.trim() ?? '', [params])

  if (!symbol) {
    return (
      <div className="flex h-svh flex-col overflow-hidden border border-border bg-card text-foreground">
        <ScalpWidgetHeader
          symbol="Лента"
          closeLabel="Закрыть ленту"
          onRemove={closeScalpTapeOverlayWindow}
          className="cursor-move bg-muted/70"
          onPointerDown={startScalpTapeOverlayDrag}
        />
        <p className="p-3 text-sm text-muted-foreground">Не указан инструмент</p>
      </div>
    )
  }

  return <ScalpTapeOverlayBody symbol={symbol} />
}

interface ScalpTapeOverlayBodyProps {
  /** Тикер */
  symbol: string
}

/**
 * Тело overlay: компактная шапка виджета и лента сделок.
 */
function ScalpTapeOverlayBody({ symbol }: ScalpTapeOverlayBodyProps) {
  const [filters, setFilters] = useState<TradeCardFilters>(() => readScalpTapeFilters(symbol))

  useEffect(() => {
    void persistTauriWindowLayout()
  }, [])

  useEffect(() => {
    setFilters(readScalpTapeFilters(symbol))
  }, [symbol])

  useEffect(() => {
    const sync = () => setFilters(readScalpTapeFilters(symbol))
    const onStorage = (event: StorageEvent) => {
      if (event.key == null || event.key === SCALP_TAPE_FILTERS_STORAGE_KEY) sync()
    }
    window.addEventListener(SCALP_TAPE_FILTERS_CHANGE_EVENT, sync)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(SCALP_TAPE_FILTERS_CHANGE_EVENT, sync)
      window.removeEventListener('storage', onStorage)
    }
  }, [symbol])

  const onFiltersChange = (next: TradeCardFilters) => {
    setFilters(writeScalpTapeFilters(symbol, next))
  }

  return (
    <div className="flex h-svh flex-col overflow-hidden border border-border bg-card text-foreground">
      <ScalpWidgetHeader
        symbol={symbol}
        closeLabel={`Закрыть ленту ${symbol}`}
        onRemove={closeScalpTapeOverlayWindow}
        className="cursor-move bg-muted/70"
        onPointerDown={startScalpTapeOverlayDrag}
        trailing={
          <InstrumentTradesFiltersPopover compact filters={filters} onChange={onFiltersChange} />
        }
      />
      <InstrumentTradesTape symbol={symbol} filters={filters} />
    </div>
  )
}
