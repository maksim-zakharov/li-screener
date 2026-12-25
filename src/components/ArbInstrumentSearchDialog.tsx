import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { searchAsterSymbols } from '@/api/aster-futures'
import { searchBinanceSymbols } from '@/api/binance-futures'
import { searchBybitSymbols } from '@/api/bybit-futures'
import { isBybitfxAvailable, searchBybitfxSymbols } from '@/api/bybitfx.api'
import { searchGateSymbols } from '@/api/gate-futures'
import { applyCompositeLegSymbol } from '@/arbitrages/arb-custom-spread-input'
import {
  buildArbLegCatalog,
  filterArbLegCatalog,
  isExternalArbLegCode,
  type ArbLegCatalogEntry,
} from '@/arbitrages/arb-leg-catalog'
import {
  getArbPairs,
  tickerToCustomArbPair,
  type ArbForexAvailability,
} from '@/arbitrages/arb-pairs'
import { Button } from '@max89701/react-bybit-uikit/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@max89701/react-bybit-uikit/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@max89701/react-bybit-uikit/select'
import { cn } from '@/lib/utils'
import {
  resolveSymbolSearchNeedle,
  resolveSymbolSearchQuery,
  resolveSymbolSearchVenue,
} from '@/chart/symbol-search-query'
import {
  searchMoexInstrumentsByContains,
  type MoexInstrumentSearchHit,
} from '@/pages/TradesPage/search-moex-instruments'

/** Тип инструмента в Symbol Search (как datafeed). */
type SymbolTypeFilter = '' | 'futures' | 'spot' | 'stock' | 'forex'

/** Биржа в фильтре результатов. */
type ExchangeFilter =
  | 'all'
  | 'MOEX'
  | 'BINANCE'
  | 'ASTER'
  | 'BYBIT'
  | 'GATEIO'
  | 'HYPERLIQUID'
  | 'FXPRO'
  | 'ALFAFX'
  | 'BCSFX'
  | 'VANTAGE'
  | 'GERCHIK'
  | 'BYBITFX'

/** Строка результата поиска. */
interface SearchRow {
  /** Код для вставки в формулу */
  symbol: string
  /** Описание */
  description: string
  /** Биржа для колонки */
  exchange: string
}

const TYPE_OPTIONS: { id: SymbolTypeFilter; label: string }[] = [
  { id: '', label: 'Все типы' },
  { id: 'futures', label: 'Фьючерсы' },
  { id: 'spot', label: 'Спот' },
  { id: 'stock', label: 'Акции' },
  { id: 'forex', label: 'Forex' },
]

const SEARCH_DEBOUNCE_MS = 300
const RESULT_LIMIT = 40

interface ArbInstrumentSearchDialogProps {
  /** Открыт */
  open: boolean
  /** Смена open */
  onOpenChange: (open: boolean) => void
  /** Доступность брокеров */
  availability: ArbForexAvailability
  /**
   * Добавить кастомный спред.
   * null = ок, иначе текст ошибки.
   */
  onAddCustom: (ticker: string) => string | null
}

/**
 * Диалог поиска инструментов в стиле TradingView Symbol Search:
 * формула спреда, фильтры типа/биржи, таблица результатов.
 */
export function ArbInstrumentSearchDialog({
  open,
  onOpenChange,
  availability,
  onAddCustom,
}: ArbInstrumentSearchDialogProps) {
  const [formula, setFormula] = useState('')
  const [symbolType, setSymbolType] = useState<SymbolTypeFilter>('')
  const [exchange, setExchange] = useState<ExchangeFilter>('all')
  const [moexHits, setMoexHits] = useState<MoexInstrumentSearchHit[]>([])
  const [cexHits, setCexHits] = useState<SearchRow[]>([])
  const [bybitfxHits, setBybitfxHits] = useState<SearchRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [highlight, setHighlight] = useState(0)
  const requestIdRef = useRef(0)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const catalogPairs = useMemo(() => getArbPairs(availability), [availability])
  const legCatalog = useMemo(() => buildArbLegCatalog(catalogPairs), [catalogPairs])
  const exchangeOptions = useMemo(
    () => buildExchangeOptions(availability),
    [availability],
  )
  const legQuery = useMemo(() => resolveSymbolSearchQuery(formula), [formula])
  const canSubmit = useMemo(() => tickerToCustomArbPair(formula) != null, [formula])

  const rows = useMemo(() => {
    return buildSearchRows({
      legQuery,
      symbolType,
      exchange,
      moexHits,
      cexHits,
      bybitfxHits,
      legCatalog,
    })
  }, [legQuery, symbolType, exchange, moexHits, cexHits, bybitfxHits, legCatalog])

  useEffect(() => {
    if (!open) {
      return
    }
    setFormula('')
    setSymbolType('')
    setExchange('all')
    setMoexHits([])
    setCexHits([])
    setBybitfxHits([])
    setError(null)
    setHighlight(0)
    window.setTimeout(() => inputRef.current?.focus(), 0)
  }, [open])

  useEffect(() => {
    if (!open) {
      return
    }
    const query = legQuery
    const queryVenue = resolveSymbolSearchVenue(query)
    const needle = resolveSymbolSearchNeedle(query)
    const skipMoex =
      (exchange !== 'all' && exchange !== 'MOEX') ||
      symbolType === 'forex' ||
      queryVenue != null
    const wantCex =
      symbolType !== 'forex' &&
      symbolType !== 'stock' &&
      symbolType !== 'spot' &&
      (exchange === 'all' ||
        exchange === 'BINANCE' ||
        exchange === 'ASTER' ||
        exchange === 'BYBIT' ||
        exchange === 'GATEIO' ||
        (queryVenue != null && queryVenue !== 'BYBITFX'))
    const wantBybitfx =
      availability.bybitfx &&
      isBybitfxAvailable() &&
      symbolType !== 'futures' &&
      symbolType !== 'spot' &&
      (queryVenue == null || queryVenue === 'BYBITFX') &&
      (exchange === 'all' || exchange === 'BYBITFX' || queryVenue === 'BYBITFX')

    if (!query) {
      setMoexHits([])
      setCexHits([])
      setBybitfxHits([])
      setLoading(false)
      return
    }

    setLoading(true)
    const requestId = ++requestIdRef.current
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const moexPromise = skipMoex
            ? Promise.resolve([] as MoexInstrumentSearchHit[])
            : searchMoexInstrumentsByContains(query, 60)
          const cexPromise = wantCex
            ? searchCexInstrumentRows({
                needle,
                exchange,
                queryVenue,
              })
            : Promise.resolve([] as SearchRow[])
          const bybitfxPromise = wantBybitfx
            ? searchBybitfxInstrumentRows({ needle, symbolType })
            : Promise.resolve([] as SearchRow[])
          const [moex, cex, bybitfx] = await Promise.all([
            moexPromise,
            cexPromise,
            bybitfxPromise,
          ])
          if (requestId !== requestIdRef.current) {
            return
          }
          setMoexHits(moex)
          setCexHits(cex)
          setBybitfxHits(bybitfx)
        } catch {
          if (requestId !== requestIdRef.current) {
            return
          }
          setMoexHits([])
          setCexHits([])
          setBybitfxHits([])
        } finally {
          if (requestId === requestIdRef.current) {
            setLoading(false)
          }
        }
      })()
    }, SEARCH_DEBOUNCE_MS)

    return () => {
      window.clearTimeout(timer)
    }
  }, [open, legQuery, exchange, symbolType, availability.bybitfx])

  useEffect(() => {
    setHighlight(0)
  }, [rows, formula])

  const insertSymbol = (symbol: string) => {
    const next = applyCompositeLegSymbol(formula, symbol)
    const withSlash = next.endsWith('/') ? next : `${next}/`
    setFormula(withSlash)
    setError(null)
    inputRef.current?.focus()
  }

  const submitFormula = () => {
    const trimmed = formula.replace(/\/+$/, '').trim()
    if (!trimmed) {
      setError('Введите тикер спреда')
      return
    }
    const err = onAddCustom(trimmed)
    if (err) {
      setError(err)
      return
    }
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(720px,calc(100dvh-2rem))] flex-col sm:max-w-2xl">
        <DialogHeader className="shrink-0 border-b border-border pb-3">
          <DialogTitle>Поиск инструментов</DialogTitle>
        </DialogHeader>
        <DialogBody className="flex min-h-0 flex-1 flex-col gap-3 pt-3">
          <div className="relative shrink-0">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              ref={inputRef}
              value={formula}
              onChange={(event) => {
                setFormula(event.target.value)
                if (error) {
                  setError(null)
                }
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown' && rows.length > 0) {
                  event.preventDefault()
                  setHighlight((prev) => (prev < rows.length - 1 ? prev + 1 : 0))
                  return
                }
                if (event.key === 'ArrowUp' && rows.length > 0) {
                  event.preventDefault()
                  setHighlight((prev) => (prev <= 0 ? rows.length - 1 : prev - 1))
                  return
                }
                if (event.key === 'Enter') {
                  event.preventDefault()
                  if (rows[highlight]) {
                    insertSymbol(rows[highlight]!.symbol)
                    return
                  }
                  if (canSubmit) {
                    submitFormula()
                  }
                  return
                }
              }}
              placeholder="Тикер или спред: GOLD-3.27/BINANCE:XAUUSDT"
              aria-label="Поиск инструментов"
              className="h-10 pr-9 pl-9"
              autoComplete="off"
            />
            {formula ? (
              <button
                type="button"
                className="absolute top-1/2 right-2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
                aria-label="Очистить"
                onClick={() => {
                  setFormula('')
                  setError(null)
                  inputRef.current?.focus()
                }}
              >
                <X className="size-4" />
              </button>
            ) : null}
          </div>

          <div className="flex shrink-0 flex-wrap gap-1.5">
            {TYPE_OPTIONS.map((opt) => {
              const active = symbolType === opt.id
              return (
                <button
                  key={opt.id || 'all'}
                  type="button"
                  className={cn(
                    'h-8 rounded-full border px-3 text-xs font-medium transition-colors',
                    active
                      ? 'border-foreground bg-foreground text-background'
                      : 'border-border bg-transparent text-muted-foreground hover:text-foreground',
                  )}
                  aria-pressed={active}
                  onClick={() => setSymbolType(opt.id)}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded border border-border">
            <div className="grid shrink-0 grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_7.5rem] gap-2 border-b border-border bg-muted/30 px-3 py-2 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              <span>Инструмент</span>
              <span>Описание</span>
              <div className="flex justify-end">
                <Select
                  value={exchange}
                  onValueChange={(value) => setExchange(value as ExchangeFilter)}
                >
                  <SelectTrigger
                    size="xs"
                    className="h-6 min-w-0 border-0 bg-transparent px-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase shadow-none"
                    aria-label="Биржа"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {exchangeOptions.map((opt) => (
                      <SelectItem key={opt.id} value={opt.id}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto" role="listbox" aria-label="Результаты">
              {loading ? (
                <div className="px-3 py-4 text-sm text-muted-foreground">Поиск…</div>
              ) : null}
              {!loading && rows.length === 0 ? (
                <div className="px-3 py-4 text-sm text-muted-foreground">
                  {legQuery ? 'Ничего не найдено' : 'Начните вводить тикер'}
                </div>
              ) : null}
              {rows.map((row, index) => {
                const active = index === highlight
                return (
                  <button
                    key={`${row.exchange}:${row.symbol}`}
                    type="button"
                    role="option"
                    aria-selected={active}
                    className={cn(
                      'grid w-full grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_7.5rem] gap-2 px-3 py-2.5 text-left text-sm hover:bg-accent',
                      active && 'bg-accent',
                    )}
                    onMouseEnter={() => setHighlight(index)}
                    onClick={() => insertSymbol(row.symbol)}
                  >
                    <span className="min-w-0 truncate font-medium tabular-nums">{row.symbol}</span>
                    <span className="min-w-0 truncate text-muted-foreground">{row.description}</span>
                    <span className="truncate text-right text-xs tracking-wide text-muted-foreground uppercase">
                      {row.exchange}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          {error ? (
            <p className="shrink-0 text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          <div className="flex shrink-0 justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Отмена
            </Button>
            <Button type="button" disabled={!canSubmit} onClick={submitFormula}>
              Добавить спред
            </Button>
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}

function buildExchangeOptions(availability: ArbForexAvailability): {
  id: ExchangeFilter
  label: string
}[] {
  const out: { id: ExchangeFilter; label: string }[] = [
    { id: 'all', label: 'Все' },
    { id: 'MOEX', label: 'MOEX' },
    { id: 'BINANCE', label: 'BINANCE' },
    { id: 'ASTER', label: 'ASTER' },
    { id: 'BYBIT', label: 'BYBIT' },
    { id: 'GATEIO', label: 'GATEIO' },
    { id: 'HYPERLIQUID', label: 'HYPERLIQUID' },
  ]
  if (availability.fxpro) {
    out.push({ id: 'FXPRO', label: 'FXPRO' })
  }
  if (availability.alfafx) {
    out.push({ id: 'ALFAFX', label: 'ALFAFX' })
  }
  if (availability.bcsfx) {
    out.push({ id: 'BCSFX', label: 'BCSFX' })
  }
  if (availability.vantage) {
    out.push({ id: 'VANTAGE', label: 'VANTAGE' })
  }
  if (availability.gerchik) {
    out.push({ id: 'GERCHIK', label: 'GERCHIK' })
  }
  if (availability.bybitfx) {
    out.push({ id: 'BYBITFX', label: 'BYBITFX' })
  }
  return out
}

function matchesMoexType(hit: MoexInstrumentSearchHit, symbolType: SymbolTypeFilter): boolean {
  if (!symbolType || symbolType === 'forex') {
    return symbolType !== 'forex'
  }
  const t = hit.type.toLowerCase()
  if (symbolType === 'futures') {
    return t.includes('future') || t.includes('forts') || t.includes('spread')
  }
  if (symbolType === 'stock') {
    return t.includes('stock') || t.includes('equity') || t.includes('share')
  }
  if (symbolType === 'spot') {
    return t.includes('currency') || t.includes('curr') || t.includes('spot')
  }
  return true
}

function venuePrefixForExchange(exchange: ExchangeFilter): string | null {
  if (exchange === 'all' || exchange === 'MOEX') {
    return null
  }
  return `${exchange}:`
}

function catalogEntryMatchesFilters(
  entry: ArbLegCatalogEntry,
  symbolType: SymbolTypeFilter,
  exchange: ExchangeFilter,
): boolean {
  const external = isExternalArbLegCode(entry.code)
  if (exchange === 'MOEX') {
    return !external
  }
  if (exchange !== 'all') {
    const prefix = venuePrefixForExchange(exchange)
    if (!prefix || !entry.code.toUpperCase().startsWith(prefix)) {
      return false
    }
  }
  if (symbolType === 'forex') {
    return /^(FXPRO|ALFAFX|BCSFX|VANTAGE|GERCHIK|BYBITFX):/i.test(entry.code)
  }
  if (symbolType === 'futures') {
    return /^(BINANCE|BYBIT|ASTER|GATEIO|HYPERLIQUID):/i.test(entry.code)
  }
  if (symbolType === 'stock') {
    return /^BYBITFX:/i.test(entry.code) || !external
  }
  if (symbolType === 'spot') {
    return !external
  }
  return true
}

async function searchCexInstrumentRows(params: {
  needle: string
  exchange: ExchangeFilter
  queryVenue: string | null
}): Promise<SearchRow[]> {
  const { needle, exchange, queryVenue } = params
  const venues: Array<'BINANCE' | 'ASTER' | 'BYBIT' | 'GATEIO'> = []
  const pick = (venue: 'BINANCE' | 'ASTER' | 'BYBIT' | 'GATEIO') => {
    if (queryVenue) {
      if (queryVenue === venue) {
        venues.push(venue)
      }
      return
    }
    if (exchange === 'all' || exchange === venue) {
      venues.push(venue)
    }
  }
  pick('BINANCE')
  pick('ASTER')
  pick('BYBIT')
  pick('GATEIO')

  const searchers: Record<
    'BINANCE' | 'ASTER' | 'BYBIT' | 'GATEIO',
    (q: string) => Promise<Array<{ symbol: string; description: string }>>
  > = {
    BINANCE: searchBinanceSymbols,
    ASTER: searchAsterSymbols,
    BYBIT: searchBybitSymbols,
    GATEIO: searchGateSymbols,
  }

  const batches = await Promise.all(
    venues.map(async (venue) => {
      try {
        const rows = await searchers[venue](needle)
        return rows.map(
          (row): SearchRow => ({
            symbol: row.symbol,
            description: row.description,
            exchange: venue,
          }),
        )
      } catch {
        return [] as SearchRow[]
      }
    }),
  )
  return batches.flat()
}

async function searchBybitfxInstrumentRows(params: {
  needle: string
  symbolType: SymbolTypeFilter
}): Promise<SearchRow[]> {
  try {
    const rows = await searchBybitfxSymbols(params.needle)
    return rows
      .filter((row) => {
        const isStock = row.symbolType === 'stock'
        if (params.symbolType === 'stock') {
          return isStock
        }
        if (params.symbolType === 'forex') {
          return !isStock
        }
        return true
      })
      .map(
        (row): SearchRow => ({
          symbol: row.symbol,
          description: row.description,
          exchange: 'BYBITFX',
        }),
      )
  } catch {
    return []
  }
}

function buildSearchRows(params: {
  legQuery: string
  symbolType: SymbolTypeFilter
  exchange: ExchangeFilter
  moexHits: MoexInstrumentSearchHit[]
  cexHits: SearchRow[]
  bybitfxHits: SearchRow[]
  legCatalog: readonly ArbLegCatalogEntry[]
}): SearchRow[] {
  const { legQuery, symbolType, exchange, moexHits, cexHits, bybitfxHits, legCatalog } = params
  const out: SearchRow[] = []
  const seen = new Set<string>()

  const push = (row: SearchRow) => {
    const key = row.symbol.toUpperCase()
    if (seen.has(key)) {
      return
    }
    seen.add(key)
    out.push(row)
  }

  for (const row of cexHits) {
    if (symbolType === 'stock' || symbolType === 'spot' || symbolType === 'forex') {
      continue
    }
    push(row)
    if (out.length >= RESULT_LIMIT) {
      return out
    }
  }

  for (const row of bybitfxHits) {
    if (symbolType === 'futures' || symbolType === 'spot') {
      continue
    }
    push(row)
    if (out.length >= RESULT_LIMIT) {
      return out
    }
  }

  if (legQuery) {
    const venueHits = filterArbLegCatalog(legCatalog, legQuery, RESULT_LIMIT).filter((entry) =>
      catalogEntryMatchesFilters(entry, symbolType, exchange),
    )
    for (const entry of venueHits) {
      push({
        symbol: entry.code,
        description: entry.venue,
        exchange: isExternalArbLegCode(entry.code)
          ? entry.code.split(':')[0]!.toUpperCase()
          : 'MOEX',
      })
      if (out.length >= RESULT_LIMIT) {
        return out
      }
    }
  }

  if (exchange === 'all' || exchange === 'MOEX') {
    for (const hit of moexHits) {
      if (!matchesMoexType(hit, symbolType)) {
        continue
      }
      push({
        symbol: hit.symbol,
        description: hit.description || hit.shortname,
        exchange: 'MOEX',
      })
      if (out.length >= RESULT_LIMIT) {
        break
      }
    }
  }

  return out.slice(0, RESULT_LIMIT)
}
