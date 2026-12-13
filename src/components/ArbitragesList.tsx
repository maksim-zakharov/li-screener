import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  ARB_ALWAYS_ON_FILTERS,
  type ArbFilterId,
  type ArbPair,
} from '@/arbitrages/arb-pairs'
import {
  formatArbNumber,
  formatArbPercent,
  type ArbQuoteRow,
} from '@/arbitrages/arb-quote'
import { useArbBbDelta } from '@/arbitrages/useArbBbDelta'
import { useArbQuotes } from '@/arbitrages/useArbQuotes'
import { ArbSpreadDetailsCard } from '@/components/ArbSpreadDetailsCard'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useIsMobile } from '@/useIsMobile'

/** Колонки сортировки списка. */
type SortKey = 'ticker' | 'last' | 'changePercent' | 'bbDelta' | 'maDelta'
/** Направление сортировки. */
type SortDir = 'asc' | 'desc'

/** Иконки плашек (как на crypto-spreads). */
const FILTER_CHIP_ICON: Partial<Record<ArbFilterId, string>> = {
  moex: 'https://s3-symbol-logo.tradingview.com/moscow-exchange--big.svg',
  stocks: 'https://s3-symbol-logo.tradingview.com/moscow-exchange--big.svg',
  hl: 'https://s2.coinmarketcap.com/static/img/coins/64x64/32196.png',
  bn: 'https://s2.coinmarketcap.com/static/img/exchanges/64x64/270.png',
  aster: 'https://s2.coinmarketcap.com/static/img/coins/64x64/36341.png',
  bybit: 'https://s2.coinmarketcap.com/static/img/exchanges/64x64/521.png',
  gate: 'https://s2.coinmarketcap.com/static/img/exchanges/64x64/302.png',
}

/** Порядок плашек над поиском. */
const FILTER_CHIPS: { id: ArbFilterId; label: string }[] = [
  { id: 'bn', label: 'Binance' },
  { id: 'aster', label: 'Aster' },
  { id: 'bybit', label: 'Bybit' },
  { id: 'gate', label: 'Gate' },
  { id: 'moex', label: 'Moex' },
  { id: 'hl', label: 'Hyperliquid' },
  { id: 'fxpro', label: 'FXPRO' },
  { id: 'alfafx', label: 'AlfaFX' },
  { id: 'bcsfx', label: 'BCSFX' },
  { id: 'vantage', label: 'Vantage' },
  { id: 'gerchik', label: 'Gerchik' },
  { id: 'stocks', label: 'Акции' },
]

interface ArbitragesListProps {
  /** Пары в списке */
  pairs: ArbPair[]
  /** Выбранный ticker */
  selectedTicker: string
  /** Выбор пары */
  onSelect: (pair: ArbPair) => void
  /** Включённые фильтры-плашки */
  filters: ReadonlySet<ArbFilterId>
  /** Смена набора фильтров */
  onFiltersChange: (filters: Set<ArbFilterId>) => void
  /** Показывать плашку FXPRO (Tauri) */
  showFxproFilter?: boolean
  /** Показывать плашку AlfaForex (MT5 аккаунт) */
  showAlfafxFilter?: boolean
  /** Показывать плашку BCS Forex (MT5 аккаунт) */
  showBcsfxFilter?: boolean
  /** Показывать плашку Vantage (Tauri, после login) */
  showVantageFilter?: boolean
  /** Показывать плашку Gerchik (MT5, после login) */
  showGerchikFilter?: boolean
  /** Live-котировки (если не переданы — подписка внутри) */
  quotes?: Record<string, ArbQuoteRow>
  /** Показывать карточку деталей под списком (десктоп) */
  showDetails?: boolean
  /** Доп. класс контейнера */
  className?: string
}

/**
 * Список котировок арбитражей (+ опционально карточка выбранного спреда).
 */
export function ArbitragesList({
  pairs,
  selectedTicker,
  onSelect,
  filters,
  onFiltersChange,
  showFxproFilter = false,
  showAlfafxFilter = false,
  showBcsfxFilter = false,
  showVantageFilter = false,
  showGerchikFilter = false,
  quotes: quotesProp,
  showDetails = true,
  className,
}: ArbitragesListProps) {
  const isMobile = useIsMobile()
  const [query, setQuery] = useState('')
  const [sortKey, setSortKey] = useState<SortKey>('maDelta')
  const [sortDir, setSortDir] = useState<SortDir>('desc')
  const quotesFromHook = useArbQuotes(quotesProp ? [] : pairs)
  const quotes = quotesProp ?? quotesFromHook
  const bbByTicker = useArbBbDelta(pairs, quotes)
  const selected = pairs.find((p) => p.ticker === selectedTicker) ?? pairs[0]
  const columnCount = 5
  const alwaysOn = useMemo(() => new Set(ARB_ALWAYS_ON_FILTERS), [])

  const visibleChips = useMemo(
    () =>
      FILTER_CHIPS.filter((chip) => {
        if (chip.id === 'fxpro') return showFxproFilter
        if (chip.id === 'alfafx') return showAlfafxFilter
        if (chip.id === 'bcsfx') return showBcsfxFilter
        if (chip.id === 'vantage') return showVantageFilter
        if (chip.id === 'gerchik') return showGerchikFilter
        return true
      }),
    [showFxproFilter, showAlfafxFilter, showBcsfxFilter, showVantageFilter, showGerchikFilter],
  )

  const filteredPairs = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) {
      return pairs
    }
    return pairs.filter((pair) => {
      const haystack = `${pair.ticker} ${pair.label} ${pair.description}`.toLowerCase()
      return haystack.includes(q)
    })
  }, [pairs, query])

  const sortedPairs = useMemo(() => {
    const list = [...filteredPairs]
    const dir = sortDir === 'asc' ? 1 : -1
    list.sort((a, b) => {
      if (sortKey === 'ticker') {
        return a.ticker.localeCompare(b.ticker, 'ru') * dir
      }
      const va =
        sortKey === 'bbDelta'
          ? (bbByTicker[a.ticker]?.delta ?? null)
          : sortKey === 'maDelta'
            ? (bbByTicker[a.ticker]?.maDelta ?? null)
            : quoteSortValue(quotes[a.ticker], sortKey)
      const vb =
        sortKey === 'bbDelta'
          ? (bbByTicker[b.ticker]?.delta ?? null)
          : sortKey === 'maDelta'
            ? (bbByTicker[b.ticker]?.maDelta ?? null)
            : quoteSortValue(quotes[b.ticker], sortKey)
      if (va == null && vb == null) {
        return a.ticker.localeCompare(b.ticker, 'ru')
      }
      if (va == null) {
        return 1
      }
      if (vb == null) {
        return -1
      }
      if (va === vb) {
        return a.ticker.localeCompare(b.ticker, 'ru')
      }
      return (va < vb ? -1 : 1) * dir
    })
    return list
  }, [bbByTicker, filteredPairs, quotes, sortDir, sortKey])

  const onSortClick = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
      return
    }
    setSortKey(key)
    setSortDir(key === 'ticker' ? 'asc' : 'desc')
  }

  const toggleFilter = (id: ArbFilterId) => {
    if (alwaysOn.has(id)) {
      return
    }
    const next = new Set(filters)
    if (next.has(id)) {
      next.delete(id)
    } else {
      next.add(id)
    }
    for (const locked of alwaysOn) {
      next.add(locked)
    }
    onFiltersChange(next)
  }

  return (
    <aside
      className={cn(
        'flex min-h-0 w-[520px] shrink-0 flex-col gap-1',
        className,
      )}
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-none bg-card">
        <div className="flex shrink-0 flex-col gap-2 px-3 py-2">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Фильтры спредов">
            {visibleChips.map((chip) => {
              const active = filters.has(chip.id)
              const locked = alwaysOn.has(chip.id)
              const iconSrc = FILTER_CHIP_ICON[chip.id]
              return (
                <Button
                  key={chip.id}
                  type="button"
                  size="xs"
                  variant={active ? 'default' : 'secondary'}
                  aria-pressed={active}
                  title={locked ? 'Moex всегда включён' : undefined}
                  className="rounded-full px-2.5"
                  onClick={() => toggleFilter(chip.id)}
                >
                  {iconSrc ? (
                    <img src={iconSrc} alt="" className="size-3.5 shrink-0 rounded-full" />
                  ) : null}
                  {chip.label}
                </Button>
              )
            })}
          </div>
          <div className="relative min-w-0">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[color:var(--placeholder)]"
            />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Поиск…"
              aria-label="Поиск арбитражей"
              className="h-8 w-full pl-8"
            />
          </div>
        </div>

        <Table
          className={cn('rounded-none', isMobile && 'table-fixed')}
          wrapperClassName={cn(
            'min-h-0 flex-1 overflow-y-auto',
            isMobile ? 'overflow-x-hidden' : 'overflow-x-auto',
          )}
          aria-label="Арбитражи"
        >
          <TableHeader className="sticky top-0 z-10 bg-card">
            <TableRow>
              <SortHeader
                label="Инструмент"
                sortKey="ticker"
                activeKey={sortKey}
                dir={sortDir}
                align="left"
                onClick={onSortClick}
                className={isMobile ? 'w-auto min-w-0' : undefined}
              />
              <SortHeader
                label="Посл. цена"
                sortKey="last"
                activeKey={sortKey}
                dir={sortDir}
                align="right"
                onClick={onSortClick}
                className={isMobile ? 'w-[4.75rem]' : undefined}
              />
              <SortHeader
                label="Изм. %"
                sortKey="changePercent"
                activeKey={sortKey}
                dir={sortDir}
                align="right"
                onClick={onSortClick}
                className={isMobile ? 'w-[4.25rem]' : undefined}
              />
              <SortHeader
                label="Δ BB15m"
                sortKey="bbDelta"
                activeKey={sortKey}
                dir={sortDir}
                align="right"
                onClick={onSortClick}
                className={isMobile ? 'w-[4.75rem]' : undefined}
              />
              <SortHeader
                label="Потенциал"
                sortKey="maDelta"
                activeKey={sortKey}
                dir={sortDir}
                align="right"
                onClick={onSortClick}
                className={isMobile ? 'w-[4.75rem]' : undefined}
              />
            </TableRow>
          </TableHeader>
          <TableBody>
            {sortedPairs.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columnCount} className="text-center text-muted-foreground">
                  Ничего не найдено
                </TableCell>
              </TableRow>
            ) : (
              sortedPairs.map((pair) => {
                const active = pair.ticker === selectedTicker
                const quote = quotes[pair.ticker]
                const bb = bbByTicker[pair.ticker]
                return (
                  <TableRow
                    key={pair.id}
                    role="option"
                    aria-selected={active}
                    data-state={active ? 'selected' : undefined}
                    className="cursor-pointer"
                    onClick={() => onSelect(pair)}
                  >
                    <TableCell
                      className={cn(
                        'min-w-0 truncate font-medium',
                        !isMobile && 'max-w-[180px]',
                      )}
                      title={pair.ticker}
                    >
                      {pair.ticker}
                    </TableCell>
                    <QuoteCells
                      quote={quote}
                      bbDelta={bb?.delta ?? null}
                      bbTitle={formatBbTitle(bb?.band ?? null)}
                      maDelta={bb?.maDelta ?? null}
                    />
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>

      {showDetails && selected ? (
        <ArbSpreadDetailsCard
          pair={selected}
          currentSpread={quotes[selected.ticker]?.last ?? null}
        />
      ) : null}
    </aside>
  )
}

interface SortHeaderProps {
  /** Текст заголовка */
  label: string
  /** Ключ колонки */
  sortKey: SortKey
  /** Активный ключ */
  activeKey: SortKey
  /** Направление */
  dir: SortDir
  /** Выравнивание */
  align: 'left' | 'right'
  /** Клик по заголовку */
  onClick: (key: SortKey) => void
  /** Доп. класс (ширина колонки на мобилке) */
  className?: string
}

function SortHeader({ label, sortKey, activeKey, dir, align, onClick, className }: SortHeaderProps) {
  const active = activeKey === sortKey
  const marker = active ? (dir === 'asc' ? ' ↑' : ' ↓') : ''

  return (
    <TableHead
      className={cn(
        align === 'right' ? 'text-right' : 'text-left',
        active ? 'text-foreground' : undefined,
        className,
      )}
      onClick={() => onClick(sortKey)}
      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      {label}
      {marker}
    </TableHead>
  )
}

function quoteSortValue(
  quote: ArbQuoteRow | undefined,
  key: Exclude<SortKey, 'ticker' | 'bbDelta' | 'maDelta'>,
): number | null {
  if (!quote) {
    return null
  }
  const value = quote[key]
  return value != null && Number.isFinite(value) ? value : null
}

function formatBbTitle(
  band: { middle: number; upper: number; lower: number } | null,
): string | undefined {
  if (!band) {
    return undefined
  }
  return `BB15m mid ${formatArbNumber(band.middle, 3)} · hi ${formatArbNumber(band.upper, 3)} · lo ${formatArbNumber(band.lower, 3)}`
}

function QuoteCells({
  quote,
  bbDelta,
  bbTitle,
  maDelta,
}: {
  quote: ArbQuoteRow | undefined
  bbDelta: number | null
  bbTitle?: string
  /** Дельта % к машке BB */
  maDelta: number | null
}) {
  const last = quote?.last ?? null
  const changePercent = quote?.changePercent ?? null
  const dirClass = toneClass(changePercent)
  const bbClass = toneClass(bbDelta)
  const maClass = toneClass(maDelta)

  return (
    <>
      <TableCell className={cn('text-right tabular-nums', dirClass)}>
        {formatArbNumber(last, 3)}
      </TableCell>
      <TableCell className={cn('text-right tabular-nums', dirClass)}>
        {formatArbPercent(changePercent, 2)}
      </TableCell>
      <TableCell className={cn('text-right tabular-nums', bbClass)} title={bbTitle}>
        {formatArbPercent(bbDelta, 2)}
      </TableCell>
      <TableCell className={cn('text-right tabular-nums', maClass)} title={bbTitle}>
        {formatArbPercent(maDelta, 2)}
      </TableCell>
    </>
  )
}

/** profit/loss класс по знаку числа. */
function toneClass(value: number | null | undefined): string {
  if (value == null || value === 0 || !Number.isFinite(value)) {
    return ''
  }
  return value > 0 ? 'profitCell' : 'lossCell'
}
