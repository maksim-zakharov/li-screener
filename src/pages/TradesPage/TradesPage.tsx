import { useEffect, useRef, useState } from 'react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { InstrumentTradesCard } from '@/pages/TradesPage/InstrumentTradesCard'
import {
  searchMoexInstrumentsByContains,
  type MoexInstrumentSearchHit,
} from '@/pages/TradesPage/search-moex-instruments'
import type { TradeCardFilters } from '@/pages/TradesPage/trade-filters'
import {
  createDefaultTradeFilters,
  loadTradesWorkspace,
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
  const searchRequestIdRef = useRef(0)

  useEffect(() => {
    saveTradesWorkspace(workspace)
  }, [workspace])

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

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 px-3 pb-3 pt-2">
      <div className="relative mx-auto w-full max-w-xl shrink-0 space-y-1">
        <h1 className="text-lg font-semibold tracking-tight">Сделки</h1>
        <p className="text-sm text-muted-foreground">
          Поиск по вхождению — выбранный инструмент добавляется карточкой в рабочее пространство.
        </p>
        <form
          className="flex gap-2"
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
      </div>

      {workspace.length === 0 ? (
        <div className="flex min-h-0 flex-1 items-center justify-center rounded border border-dashed border-border text-sm text-muted-foreground">
          Добавьте инструмент — карточка появится здесь
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 auto-rows-[minmax(18rem,1fr)] grid-cols-1 gap-px overflow-auto md:grid-cols-2 xl:grid-cols-3">
          {workspace.map((item) => (
            <div key={item.symbol} className="min-h-[18rem]">
              <InstrumentTradesCard
                symbol={item.symbol}
                title={item.title}
                filters={item.filters}
                onFiltersChange={(filters) => updateFilters(item.symbol, filters)}
                onRemove={removeInstrument}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
