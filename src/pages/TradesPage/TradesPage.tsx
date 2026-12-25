import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { GridSizeSelectorButton } from '@/components/GridSizeSelectorButton'
import type { GridSize } from '@/components/GridSizeSelector'
import { Button } from '@max89701/react-bybit-uikit/button'
import { Input } from '@max89701/react-bybit-uikit/input'
import { cn } from '@/lib/utils'
import { InstrumentTradesCard } from '@/pages/TradesPage/InstrumentTradesCard'
import {
  searchMoexInstrumentsByContains,
  type MoexInstrumentSearchHit,
} from '@/pages/TradesPage/search-moex-instruments'
import type { TradeCardFilters } from '@/pages/TradesPage/trade-filters'
import {
  createDefaultTradeFilters,
  loadTradesGridSize,
  loadTradesWorkspace,
  saveTradesGridSize,
  saveTradesWorkspace,
  type TradesWorkspaceItem,
} from '@/pages/TradesPage/trades-workspace-storage'

const SEARCH_DEBOUNCE_MS = 300

/**
 * Страница «Сделки»: поиск по вхождению → карточка в рабочее пространство.
 */
export function TradesPage() {
  const [searchInput, setSearchInput] = useState('')
  const [searchResults, setSearchResults] = useState<MoexInstrumentSearchHit[]>([])
  const [searchLoading, setSearchLoading] = useState(false)
  const [workspace, setWorkspace] = useState<TradesWorkspaceItem[]>(() => loadTradesWorkspace())
  const [gridSize, setGridSize] = useState<GridSize>(() => loadTradesGridSize())
  const [page, setPage] = useState(0)
  const searchRequestIdRef = useRef(0)

  const cellCount = Math.max(1, gridSize.rows * gridSize.cols)
  const pageCount = Math.max(1, Math.ceil(Math.max(workspace.length, 1) / cellCount))
  const safePage = Math.min(page, pageCount - 1)

  const pageItems = useMemo(() => {
    const start = safePage * cellCount
    const slice = workspace.slice(start, start + cellCount)
    const padded: Array<TradesWorkspaceItem | null> = [...slice]
    while (padded.length < cellCount) {
      padded.push(null)
    }
    return padded
  }, [workspace, safePage, cellCount])

  useEffect(() => {
    saveTradesWorkspace(workspace)
  }, [workspace])

  useEffect(() => {
    saveTradesGridSize(gridSize)
  }, [gridSize])

  useEffect(() => {
    setPage((prev) => Math.min(prev, Math.max(0, pageCount - 1)))
  }, [pageCount])

  useEffect(() => {
    const query = searchInput.trim()
    if (query.length < 1) {
      setSearchResults([])
      setSearchLoading(false)
      return
    }

    setSearchLoading(true)
    const requestId = ++searchRequestIdRef.current
    const timer = window.setTimeout(() => {
      void searchMoexInstrumentsByContains(query)
        .then((rows) => {
          if (requestId !== searchRequestIdRef.current) return
          setSearchResults(rows)
        })
        .catch(() => {
          if (requestId !== searchRequestIdRef.current) return
          setSearchResults([])
        })
        .finally(() => {
          if (requestId !== searchRequestIdRef.current) return
          setSearchLoading(false)
        })
    }, SEARCH_DEBOUNCE_MS)

    return () => {
      window.clearTimeout(timer)
    }
  }, [searchInput])

  const addInstrument = (security: MoexInstrumentSearchHit) => {
    const symbol = security.symbol.trim()
    if (!symbol) return
    setWorkspace((prev) => {
      if (prev.some((item) => item.symbol.toUpperCase() === symbol.toUpperCase())) {
        return prev
      }
      return [
        ...prev,
        {
          symbol,
          title: security.shortname || security.description || symbol,
          filters: createDefaultTradeFilters(),
        },
      ]
    })
    setSearchInput('')
    setSearchResults([])
  }

  const addFromInput = () => {
    const raw = searchInput.replace(/^MOEX:/i, '').trim()
    if (!raw) return
    const needle = raw.toLowerCase()
    const fromSearch =
      searchResults.find((row) => row.symbol.toLowerCase() === needle) ??
      searchResults.find((row) => row.symbol.toLowerCase().includes(needle)) ??
      searchResults[0]
    if (fromSearch) {
      addInstrument(fromSearch)
      return
    }
    const symbol = raw.toUpperCase()
    setWorkspace((prev) => {
      if (prev.some((item) => item.symbol.toUpperCase() === symbol)) {
        return prev
      }
      return [...prev, { symbol, title: symbol, filters: createDefaultTradeFilters() }]
    })
    setSearchInput('')
    setSearchResults([])
  }

  const removeInstrument = (symbol: string) => {
    setWorkspace((prev) => prev.filter((item) => item.symbol !== symbol))
  }

  const updateFilters = (symbol: string, filters: TradeCardFilters) => {
    setWorkspace((prev) =>
      prev.map((item) => (item.symbol === symbol ? { ...item, filters } : item)),
    )
  }

  const handleGridSizeChange = (size: GridSize) => {
    setGridSize(size)
    setPage(0)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 px-3 pb-3 pt-2">
      <div className="relative flex w-full shrink-0 items-center gap-3">
        <h1 className="shrink-0 text-lg font-semibold tracking-tight">Сделки</h1>
        <form
          className="flex min-w-0 flex-1 gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            addFromInput()
          }}
        >
          <div className="relative min-w-0 flex-1">
            <Input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Тикер или название…"
              aria-label="Поиск инструмента"
              autoComplete="off"
            />
            {(searchLoading || searchResults.length > 0 || searchInput.trim().length > 0) &&
            searchInput.trim().length > 0 ? (
              <div className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded border border-border bg-popover shadow-md">
                {searchLoading ? (
                  <div className="px-3 py-2 text-xs text-muted-foreground">Поиск…</div>
                ) : null}
                {!searchLoading &&
                  searchResults.map((row) => (
                    <button
                      key={row.symbol}
                      type="button"
                      className={cn(
                        'flex w-full flex-col gap-0.5 px-3 py-2 text-left text-sm hover:bg-accent',
                        'focus-visible:bg-accent focus-visible:outline-none',
                      )}
                      onClick={() => addInstrument(row)}
                    >
                      <span className="font-medium tabular-nums">{row.symbol}</span>
                      <span className="truncate text-xs text-muted-foreground">
                        {row.shortname}
                        {row.type ? ` · ${row.type}` : ''}
                      </span>
                    </button>
                  ))}
                {!searchLoading && searchResults.length === 0 ? (
                  <div className="px-3 py-2 text-xs text-muted-foreground">Ничего не найдено</div>
                ) : null}
              </div>
            ) : null}
          </div>
          <button
            type="submit"
            className="inline-flex h-10 shrink-0 items-center rounded-[var(--size-4,4px)] border border-input bg-input px-3 text-sm hover:bg-accent"
          >
            Добавить
          </button>
        </form>
        {pageCount > 1 ? (
          <div className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={safePage <= 0}
              aria-label="Предыдущая страница сетки"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="min-w-[3rem] text-center text-xs tabular-nums text-muted-foreground">
              {safePage + 1}/{pageCount}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={safePage >= pageCount - 1}
              aria-label="Следующая страница сетки"
              onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        ) : null}
        <GridSizeSelectorButton
          value={gridSize}
          onSelect={handleGridSizeChange}
          maxRows={10}
          maxCols={10}
          compact
          triggerClassName="h-10 w-10"
        />
      </div>

      {workspace.length === 0 ? (
        <div className="flex min-h-0 flex-1 items-center justify-center rounded border border-dashed border-border text-sm text-muted-foreground">
          Добавьте инструмент — карточка появится здесь
        </div>
      ) : (
        <div
          className="grid min-h-0 flex-1 gap-px overflow-hidden"
          style={{
            gridTemplateColumns: `repeat(${gridSize.cols}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${gridSize.rows}, minmax(0, 1fr))`,
          }}
        >
          {pageItems.map((item, index) => {
            if (!item) {
              return <div key={`empty-${safePage}-${index}`} className="min-h-0" />
            }
            return (
              <div key={item.symbol} className="min-h-0 overflow-hidden">
                <InstrumentTradesCard
                  symbol={item.symbol}
                  title={item.title}
                  filters={item.filters}
                  onFiltersChange={(filters) => updateFilters(item.symbol, filters)}
                  onRemove={removeInstrument}
                />
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
