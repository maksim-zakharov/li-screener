import { useMemo, useState } from 'react'
import { Search, Settings2 } from 'lucide-react'
import {
  type ArbCategoryId,
  type ArbForexAvailability,
  type ArbPair,
  type ArbSourceId,
  type ArbSpreadTypeId,
} from '@/arbitrages/arb-pairs'
import {
  formatArbNumber,
  formatArbPercent,
  type ArbQuoteRow,
} from '@/arbitrages/arb-quote'
import { useArbBbDelta } from '@/arbitrages/useArbBbDelta'
import { useArbQuotes } from '@/arbitrages/useArbQuotes'
import { ArbListSettingsDialog } from '@/components/ArbListSettingsDialog'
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
import { cn } from '@/lib/utils'
import { useIsMobile } from '@/useIsMobile'

/** Колонки сортировки списка. */
type SortKey = 'ticker' | 'last' | 'changePercent' | 'bbDelta' | 'maDelta'
/** Направление сортировки. */
type SortDir = 'asc' | 'desc'

interface ArbitragesListProps {
  /** Пары в списке */
  pairs: ArbPair[]
  /** Выбранный ticker */
  selectedTicker: string
  /** Выбор пары */
  onSelect: (pair: ArbPair) => void
  /** Включённые источники */
  sources: ReadonlySet<ArbSourceId>
  /** Включённые категории */
  categories: ReadonlySet<ArbCategoryId>
  /** Включённые типы спреда */
  spreadTypes: ReadonlySet<ArbSpreadTypeId>
  /** Смена источников */
  onSourcesChange: (sources: Set<ArbSourceId>) => void
  /** Смена категорий */
  onCategoriesChange: (categories: Set<ArbCategoryId>) => void
  /** Смена типов спреда */
  onSpreadTypesChange: (spreadTypes: Set<ArbSpreadTypeId>) => void
  /** Доступность брокеров */
  availability: ArbForexAvailability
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
  sources,
  categories,
  spreadTypes,
  onSourcesChange,
  onCategoriesChange,
  onSpreadTypesChange,
  availability,
  quotes: quotesProp,
  showDetails = true,
  className,
}: ArbitragesListProps) {
  const isMobile = useIsMobile()
  const [query, setQuery] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [sortKey, setSortKey] = useState<SortKey>('maDelta')
  const [sortDir, setSortDir] = useState<SortDir>('desc')
  const quotesFromHook = useArbQuotes(quotesProp ? [] : pairs)
  const quotes = quotesProp ?? quotesFromHook
  const bbByTicker = useArbBbDelta(pairs, quotes)
  const selected = pairs.find((p) => p.ticker === selectedTicker) ?? pairs[0]
  const columnCount = 5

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
      /** Потенциал — по |машке|, чтобы ± одинаково высоко при desc. */
      const sa = sortKey === 'maDelta' ? Math.abs(va) : va
      const sb = sortKey === 'maDelta' ? Math.abs(vb) : vb
      if (sa === sb) {
        return a.ticker.localeCompare(b.ticker, 'ru')
      }
      return (sa < sb ? -1 : 1) * dir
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
        <div className="flex shrink-0 flex-col gap-2 px-3 py-2">
          <div className="flex items-center gap-1.5">
            <div className="relative min-w-0 flex-1">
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
            <Button
              type="button"
              size="icon-sm"
              variant="secondary"
              aria-label="Настройки списка"
              title="Настройки списка"
              onClick={() => setSettingsOpen(true)}
            >
              <Settings2 className="size-4" />
            </Button>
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

      <ArbListSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        sources={sources}
        categories={categories}
        spreadTypes={spreadTypes}
        onSourcesChange={onSourcesChange}
        onCategoriesChange={onCategoriesChange}
        onSpreadTypesChange={onSpreadTypesChange}
        availability={availability}
      />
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
