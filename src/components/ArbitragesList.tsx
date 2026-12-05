import { useEffect, useMemo, useState } from 'react'
import { cn } from '@/lib/utils'
import type { ArbListId, ArbPair } from '@/arbitrages/arb-pairs'
import {
  formatArbNumber,
  formatArbPercent,
  type ArbQuoteRow,
} from '@/arbitrages/arb-quote'
import { useArbBbDelta } from '@/arbitrages/useArbBbDelta'
import { useArbQuotes } from '@/arbitrages/useArbQuotes'
import { ArbSpreadDetailsCard } from '@/components/ArbSpreadDetailsCard'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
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
type SortKey = 'ticker' | 'last' | 'change' | 'changePercent' | 'bbDelta'
/** Направление сортировки. */
type SortDir = 'asc' | 'desc'

/** Опции выбора списка. */
const LIST_OPTIONS: { value: ArbListId; label: string }[] = [
  { value: 'forex', label: 'Форекс' },
  { value: 'stocks', label: 'Акции' },
]

interface ArbitragesListProps {
  /** Пары в списке */
  pairs: ArbPair[]
  /** Выбранный ticker */
  selectedTicker: string
  /** Выбор пары */
  onSelect: (pair: ArbPair) => void
  /** Активный список (Форекс / Акции) */
  listId: ArbListId
  /** Смена списка */
  onListChange: (listId: ArbListId) => void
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
  listId,
  onListChange,
  quotes: quotesProp,
  showDetails = true,
  className,
}: ArbitragesListProps) {
  const isMobile = useIsMobile()
  const [query, setQuery] = useState('')
  const [sortKey, setSortKey] = useState<SortKey>('bbDelta')
  const [sortDir, setSortDir] = useState<SortDir>('desc')
  const quotesFromHook = useArbQuotes(quotesProp ? [] : pairs)
  const quotes = quotesProp ?? quotesFromHook
  const bbByTicker = useArbBbDelta(pairs, quotes)
  const selected = pairs.find((p) => p.ticker === selectedTicker) ?? pairs[0]
  /** На мобилке без колонки «Изм.» — меньше колонок, без горизонтального скролла. */
  const showChangeColumn = !isMobile
  const columnCount = showChangeColumn ? 5 : 4

  useEffect(() => {
    if (!showChangeColumn && sortKey === 'change') {
      setSortKey('changePercent')
    }
  }, [showChangeColumn, sortKey])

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
          : quoteSortValue(quotes[a.ticker], sortKey)
      const vb =
        sortKey === 'bbDelta'
          ? (bbByTicker[b.ticker]?.delta ?? null)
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

  return (
    <aside
      className={cn(
        'flex min-h-0 w-[520px] shrink-0 flex-col gap-1',
        className,
      )}
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-none bg-card">
        <div className="flex shrink-0 gap-2 px-3 py-2">
          <Select value={listId} onValueChange={(value) => onListChange(value as ArbListId)}>
            <SelectTrigger size="sm" aria-label="Список арбитражей" className="w-[108px] shrink-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LIST_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск…"
            aria-label="Поиск арбитражей"
            className="h-8 min-w-0 flex-1"
          />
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
              {showChangeColumn ? (
                <SortHeader
                  label="Изм."
                  sortKey="change"
                  activeKey={sortKey}
                  dir={sortDir}
                  align="right"
                  onClick={onSortClick}
                />
              ) : null}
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
                      showChange={showChangeColumn}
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
  key: Exclude<SortKey, 'ticker' | 'bbDelta'>,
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
  showChange = true,
}: {
  quote: ArbQuoteRow | undefined
  bbDelta: number | null
  bbTitle?: string
  /** Колонка абсолютного изменения (скрыта на мобилке) */
  showChange?: boolean
}) {
  const last = quote?.last ?? null
  const change = quote?.change ?? null
  const changePercent = quote?.changePercent ?? null
  const dirClass = toneClass(change)
  const bbClass = toneClass(bbDelta)

  return (
    <>
      <TableCell className={cn('text-right tabular-nums', dirClass)}>
        {formatArbNumber(last, 3)}
      </TableCell>
      {showChange ? (
        <TableCell className={cn('text-right tabular-nums', dirClass)}>
          {formatArbNumber(change, 3)}
        </TableCell>
      ) : null}
      <TableCell className={cn('text-right tabular-nums', dirClass)}>
        {formatArbPercent(changePercent, 2)}
      </TableCell>
      <TableCell className={cn('text-right tabular-nums', bbClass)} title={bbTitle}>
        {formatArbPercent(bbDelta, 2)}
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
