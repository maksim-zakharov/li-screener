import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { List, type RowComponentProps } from 'react-window'
import { Search, Star } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@max89701/react-bybit-uikit/input'
import { cn } from '@/lib/utils'
import {
  filterScalpInstruments,
  formatScalpPriceStepValue,
  loadScalpInstrumentCatalog,
  SCALP_MARKETS,
  scalpCategoriesForMarket,
  scalpCategoryLabel,
  type ScalpCategoryId,
  type ScalpInstrumentRow,
  type ScalpMarketKind,
} from '@/pages/ScalpPage/scalp-instrument-catalog'
import { isScalpCryptoMarket, isScalpCryptoTicker, scalpSymbolMatchKey } from '@/pages/ScalpPage/scalp-crypto'
import {
  listScalpTradeBrokers,
  loadScalpTradeBrokerPreference,
  saveScalpTradeBrokerPreference,
  type ScalpTradeBroker,
  type ScalpTradeBrokerOption,
} from '@/pages/ScalpPage/scalp-trade-broker'
import {
  loadScalpFavorites,
  loadScalpRecent,
  saveScalpFavorites,
  type ScalpWidgetKind,
} from '@/pages/ScalpPage/scalp-workspace-storage'
import { CASSANDRA_SETTINGS_EVENT } from '@/trade/cassandra-trade/useCassandraPositionsSync'

const ROW_HEIGHT_PX = 28
const GRID_TEMPLATE =
  '2rem minmax(7rem,0.9fr) minmax(10rem,1.4fr) minmax(6rem,0.8fr) 6.5rem 7.5rem'

type ListTab = 'all' | 'favorites' | 'recent'

interface ScalpInstrumentSearchDialogProps {
  /** Открыта */
  open: boolean
  /** Какой виджет добавляем */
  widgetKind: ScalpWidgetKind
  /** Смена open */
  onOpenChange: (open: boolean) => void
  /** Выбран инструмент и брокер торговли */
  onSelect: (row: ScalpInstrumentRow, tradeBroker: ScalpTradeBroker) => void
}

interface InstrumentVirtualRowProps {
  rows: readonly ScalpInstrumentRow[]
  favorites: ReadonlySet<string>
  highlight: number
  onHighlight: (index: number) => void
  onSelect: (row: ScalpInstrumentRow) => void
  onToggleFavorite: (symbol: string) => void
}

/**
 * Модалка выбора инструмента в стиле CScalp: площадки, поиск, категории, таблица.
 */
export function ScalpInstrumentSearchDialog({
  open,
  widgetKind,
  onOpenChange,
  onSelect,
}: ScalpInstrumentSearchDialogProps) {
  const [brokers, setBrokers] = useState<ScalpTradeBrokerOption[]>(() => listScalpTradeBrokers())
  const [tradeBroker, setTradeBroker] = useState<ScalpTradeBroker>(() => loadScalpTradeBrokerPreference())
  const [market, setMarket] = useState<ScalpMarketKind>('forts')
  const [query, setQuery] = useState('')
  const [listTab, setListTab] = useState<ListTab>('all')
  const [category, setCategory] = useState<ScalpCategoryId>('all')
  const [rows, setRows] = useState<ScalpInstrumentRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [favorites, setFavorites] = useState<string[]>(() => loadScalpFavorites())
  const [recent, setRecent] = useState<string[]>(() => loadScalpRecent())
  const [highlight, setHighlight] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const markets = useMemo(
    () =>
      widgetKind === 'twap' || widgetKind === 'tape'
        ? SCALP_MARKETS.filter((item) => !isScalpCryptoMarket(item.market))
        : SCALP_MARKETS,
    [widgetKind],
  )
  const showBroker = widgetKind === 'orderbook' && !isScalpCryptoMarket(market)
  const categories = scalpCategoriesForMarket(market)
  const favoriteSet = useMemo(
    () => new Set(favorites.map((symbol) => scalpSymbolMatchKey(symbol))),
    [favorites],
  )

  const visibleRows = useMemo(
    () =>
      filterScalpInstruments({
        rows,
        query,
        category,
        listTab,
        favorites: favoriteSet,
        recent,
      }),
    [rows, query, category, listTab, favoriteSet, recent],
  )

  useEffect(() => {
    if (!open) return
    setQuery('')
    setListTab('all')
    setHighlight(0)
    setFavorites(loadScalpFavorites())
    setRecent(loadScalpRecent())
    const nextBrokers = listScalpTradeBrokers()
    setBrokers(nextBrokers)
    setTradeBroker(loadScalpTradeBrokerPreference(nextBrokers))
    setMarket('forts')
    setCategory('FUT')
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30)
    return () => window.clearTimeout(timer)
  }, [open, widgetKind])

  useEffect(() => {
    if (!open) return
    const refreshBrokers = () => {
      const nextBrokers = listScalpTradeBrokers()
      setBrokers(nextBrokers)
      setTradeBroker((prev) =>
        nextBrokers.some((item) => item.id === prev) ? prev : loadScalpTradeBrokerPreference(nextBrokers),
      )
    }
    window.addEventListener(CASSANDRA_SETTINGS_EVENT, refreshBrokers)
    window.addEventListener('storage', refreshBrokers)
    return () => {
      window.removeEventListener(CASSANDRA_SETTINGS_EVENT, refreshBrokers)
      window.removeEventListener('storage', refreshBrokers)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const cats = scalpCategoriesForMarket(market)
    setCategory((prev) => {
      if (cats.includes(prev) && prev !== 'all') return prev
      return market === 'forts' ? 'FUT' : 'all'
    })
  }, [open, market])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    setError(null)
    void loadScalpInstrumentCatalog(market)
      .then((catalog) => {
        if (cancelled) return
        setRows(catalog)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setRows([])
        setError(err instanceof Error ? err.message : 'Не удалось загрузить инструменты')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, market])

  useEffect(() => {
    setHighlight(0)
  }, [query, listTab, category, market, tradeBroker])

  const selectBroker = useCallback((broker: ScalpTradeBroker) => {
    setTradeBroker(broker)
    saveScalpTradeBrokerPreference(broker)
  }, [])

  const selectRow = useCallback(
    (row: ScalpInstrumentRow) => {
      const broker =
        widgetKind === 'orderbook' && !isScalpCryptoTicker(row.symbol) ? tradeBroker : 'alor'
      onSelect(row, broker)
      onOpenChange(false)
    },
    [onOpenChange, onSelect, tradeBroker, widgetKind],
  )

  const toggleFavorite = useCallback((symbol: string) => {
    const key = scalpSymbolMatchKey(symbol)
    setFavorites((prev) => {
      const next = prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
      saveScalpFavorites(next)
      return next
    })
  }, [])

  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setHighlight((prev) => Math.min(visibleRows.length - 1, prev + 1))
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setHighlight((prev) => Math.max(0, prev - 1))
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      const row = visibleRows[highlight]
      if (row) selectRow(row)
    }
  }

  const rowProps = useMemo<InstrumentVirtualRowProps>(
    () => ({
      rows: visibleRows,
      favorites: favoriteSet,
      highlight,
      onHighlight: setHighlight,
      onSelect: selectRow,
      onToggleFavorite: toggleFavorite,
    }),
    [visibleRows, favoriteSet, highlight, selectRow, toggleFavorite],
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:h-[min(740px,calc(100dvh-2rem))] sm:max-w-[1120px]"
        showCloseButton
      >
        <div className="flex h-[min(740px,calc(100dvh-2rem))] min-h-0 flex-col sm:h-full">
          <div className="flex shrink-0 items-center border-b border-border px-4 py-3 pr-12">
            <DialogTitle className="text-base font-semibold">Выбор инструмента</DialogTitle>
          </div>

          <div className="flex min-h-0 flex-1">
            <aside className="flex w-[248px] shrink-0 flex-col border-r border-border">
              <div className="min-h-0 flex-1 overflow-y-auto p-2">
                {showBroker ? (
                  <>
                    <p className="mb-1 px-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                      Брокер
                    </p>
                    {brokers.map((item) => (
                      <BrokerButton
                        key={item.id}
                        broker={item}
                        active={item.id === tradeBroker}
                        onClick={() => selectBroker(item.id)}
                      />
                    ))}
                  </>
                ) : null}
                <p
                  className={cn(
                    'mb-1 px-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase',
                    showBroker && 'mt-2',
                  )}
                >
                  Рынок
                </p>
                {markets.map((item) => (
                  <button
                    key={item.market}
                    type="button"
                    className={cn(
                      'mb-1 flex h-8 w-full items-center rounded px-2 text-left text-sm',
                      market === item.market
                        ? 'bg-accent text-foreground'
                        : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                    )}
                    onClick={() => setMarket(item.market)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="border-t border-border p-2">
                {categories.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className={cn(
                      'flex h-8 w-full items-center rounded px-2 text-left text-sm',
                      category === item
                        ? 'bg-accent text-foreground'
                        : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                    )}
                    onClick={() => setCategory(item)}
                  >
                    {scalpCategoryLabel(item)}
                  </button>
                ))}
              </div>
            </aside>

            <section className="flex min-h-0 min-w-0 flex-1 flex-col">
              <div className="flex shrink-0 flex-col gap-2 p-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    ref={inputRef}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={onSearchKeyDown}
                    placeholder="Поиск"
                    className="pl-8"
                    autoComplete="off"
                  />
                </div>
                <div className="flex gap-1">
                  <ListTabButton active={listTab === 'all'} onClick={() => setListTab('all')}>
                    Все
                  </ListTabButton>
                  <ListTabButton
                    active={listTab === 'favorites'}
                    onClick={() => setListTab('favorites')}
                  >
                    Избранное
                  </ListTabButton>
                  <ListTabButton active={listTab === 'recent'} onClick={() => setListTab('recent')}>
                    Последние
                  </ListTabButton>
                </div>
              </div>

              <div
                className="grid shrink-0 border-y border-border bg-muted/40 px-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase"
                style={{ gridTemplateColumns: GRID_TEMPLATE }}
              >
                <span />
                <span className="px-2 py-1.5">Символ</span>
                <span className="px-2 py-1.5">Полное наименование</span>
                <span className="px-2 py-1.5">Базовый актив</span>
                <span className="px-2 py-1.5">Экспирация</span>
                <span className="px-2 py-1.5">Стоимость шага цены</span>
              </div>

              <div className="relative min-h-0 flex-1">
                {loading ? (
                  <p className="p-4 text-sm text-muted-foreground">Загрузка инструментов…</p>
                ) : error ? (
                  <p className="p-4 text-sm text-destructive">{error}</p>
                ) : visibleRows.length === 0 ? (
                  <p className="p-4 text-sm text-muted-foreground">Ничего не найдено</p>
                ) : (
                  <List
                    className="absolute inset-0"
                    rowComponent={InstrumentVirtualRow}
                    rowCount={visibleRows.length}
                    rowHeight={ROW_HEIGHT_PX}
                    rowProps={rowProps}
                    overscanCount={16}
                  />
                )}
              </div>
            </section>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function BrokerButton({
  broker,
  active,
  onClick,
}: {
  broker: ScalpTradeBrokerOption
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      title={broker.hint}
      className={cn(
        'mb-1 flex w-full items-center gap-2 rounded border px-2 py-1.5 text-left',
        active
          ? 'border-primary bg-accent text-foreground'
          : 'border-transparent hover:bg-accent/50',
      )}
      onClick={onClick}
    >
      <span className="inline-flex size-6 shrink-0 items-center justify-center rounded bg-orange-500/90 text-[9px] font-bold text-white">
        {broker.badge}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs">{broker.title}</span>
        <span className="block truncate text-[10px] text-muted-foreground">{broker.hint}</span>
      </span>
    </button>
  )
}

function ListTabButton({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: string
}) {
  return (
    <button
      type="button"
      className={cn(
        'h-8 rounded-full px-3 text-sm',
        active ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60',
      )}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

function InstrumentVirtualRow({
  index,
  style,
  ariaAttributes,
  rows,
  favorites,
  highlight,
  onHighlight,
  onSelect,
  onToggleFavorite,
}: RowComponentProps<InstrumentVirtualRowProps>) {
  const row = rows[index]
  if (!row) return null
  const favorite = favorites.has(scalpSymbolMatchKey(row.symbol))
  const active = index === highlight

  return (
    <div {...ariaAttributes} style={style}>
      <div
        role="button"
        tabIndex={0}
        className={cn(
          'grid h-full w-full cursor-pointer items-center px-1 text-xs',
          active ? 'bg-accent' : 'hover:bg-accent/50',
        )}
        style={{ gridTemplateColumns: GRID_TEMPLATE }}
        onMouseEnter={() => onHighlight(index)}
        onClick={() => onSelect(row)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            onSelect(row)
          }
        }}
      >
        <button
          type="button"
          className="inline-flex size-7 items-center justify-center text-muted-foreground hover:text-amber-400"
          aria-label={favorite ? 'Убрать из избранного' : 'В избранное'}
          onClick={(event) => {
            event.stopPropagation()
            onToggleFavorite(row.symbol)
          }}
        >
          <Star className={cn('size-3.5', favorite && 'fill-amber-400 text-amber-400')} />
        </button>
        <span className="truncate px-2 font-medium tabular-nums">{row.symbol}</span>
        <span className="truncate px-2 text-muted-foreground">{row.fullName}</span>
        <span className="truncate px-2">{row.underlying}</span>
        <span className="truncate px-2 tabular-nums">{row.expirationLabel}</span>
        <span className="truncate px-2 tabular-nums">
          {formatScalpPriceStepValue(row.priceStepValue)}
        </span>
      </div>
    </div>
  )
}

