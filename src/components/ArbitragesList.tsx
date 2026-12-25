import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { Plus, Search, Settings2, Star, Trash2 } from 'lucide-react'
import {
  loadArbListFavorites,
  saveArbListFavorites,
} from '@/arbitrages/arb-list-favorites-storage'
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
import { ArbInstrumentSearchDialog } from '@/components/ArbInstrumentSearchDialog'
import { ArbListSettingsDialog } from '@/components/ArbListSettingsDialog'
import {
  clampArbDetailsCardHeight,
  loadArbDetailsCardHeight,
  saveArbDetailsCardHeight,
} from '@/arbitrages/arb-details-card-height-storage'
import { ArbSpreadDetailsCard } from '@/components/ArbSpreadDetailsCard'
import { Button } from '@max89701/react-bybit-uikit/button'
import { Input } from '@max89701/react-bybit-uikit/input'
import { Tabs } from '@max89701/react-bybit-uikit/tabs'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@max89701/react-bybit-uikit/table'
import { UnderlineTabsList, UnderlineTabsTrigger } from '@max89701/react-bybit-uikit/underline-tabs'
import { cn } from '@/lib/utils'
import { useIsMobile } from '@/useIsMobile'

/** Колонки сортировки списка. */
type SortKey = 'ticker' | 'last' | 'changePercent' | 'bbDelta' | 'maDelta'
/** Направление сортировки. */
type SortDir = 'asc' | 'desc'
/** Вкладка списка: все спреды / избранное. */
type ListTab = 'spreads' | 'favorites'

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
  /** Тикеры кастомных спредов */
  customTickers?: ReadonlySet<string>
  /** Добавить кастомный спред; null = ок, иначе текст ошибки */
  onAddCustom?: (ticker: string) => string | null
  /** Удалить кастомный спред */
  onRemoveCustom?: (ticker: string) => void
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
  customTickers,
  onAddCustom,
  onRemoveCustom,
  showDetails = true,
  className,
}: ArbitragesListProps) {
  const isMobile = useIsMobile()
  const [query, setQuery] = useState('')
  const [listTab, setListTab] = useState<ListTab>('spreads')
  const [favoriteTickers, setFavoriteTickers] = useState<string[]>(() => loadArbListFavorites())
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [sortKey, setSortKey] = useState<SortKey>('maDelta')
  const [sortDir, setSortDir] = useState<SortDir>('desc')
  const asideRef = useRef<HTMLElement>(null)
  const [detailsHeight, setDetailsHeight] = useState(() => loadArbDetailsCardHeight())
  const detailsHeightRef = useRef(detailsHeight)

  useEffect(() => {
    detailsHeightRef.current = detailsHeight
  }, [detailsHeight])

  useEffect(() => {
    const el = asideRef.current
    if (!el) {
      return
    }
    const clampToParent = () => {
      const parentH = el.clientHeight
      if (!(parentH > 0)) {
        return
      }
      const maxH = Math.max(160, parentH - 180)
      const next = clampArbDetailsCardHeight(detailsHeightRef.current, maxH)
      if (next === detailsHeightRef.current) {
        return
      }
      detailsHeightRef.current = next
      setDetailsHeight(next)
      saveArbDetailsCardHeight(next)
    }
    clampToParent()
    const observer = new ResizeObserver(clampToParent)
    observer.observe(el)
    return () => {
      observer.disconnect()
    }
  }, [])
  const quotesFromHook = useArbQuotes(quotesProp ? [] : pairs)
  const quotes = quotesProp ?? quotesFromHook
  const bbByTicker = useArbBbDelta(pairs, quotes)
  const selected = pairs.find((p) => p.ticker === selectedTicker) ?? pairs[0]
  const isFavoritesTab = listTab === 'favorites'
  const columnCount = 5
  const favoriteSet = useMemo(() => new Set(favoriteTickers), [favoriteTickers])
  const customSet = useMemo(
    () => customTickers ?? new Set<string>(),
    [customTickers],
  )

  useEffect(() => {
    saveArbListFavorites(favoriteTickers)
  }, [favoriteTickers])

  const filteredPairs = useMemo(() => {
    const q = query.trim().toLowerCase()
    const base = isFavoritesTab
      ? pairs.filter((pair) => favoriteSet.has(pair.ticker))
      : pairs
    if (!q) {
      return base
    }
    return base.filter((pair) => {
      const haystack = `${pair.ticker} ${pair.label} ${pair.description}`.toLowerCase()
      return haystack.includes(q)
    })
  }, [favoriteSet, isFavoritesTab, pairs, query])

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

  const toggleFavorite = (ticker: string) => {
    setFavoriteTickers((prev) => {
      if (prev.includes(ticker)) {
        return prev.filter((item) => item !== ticker)
      }
      return [...prev, ticker]
    })
  }

  const removeFavorite = (ticker: string) => {
    setFavoriteTickers((prev) => prev.filter((item) => item !== ticker))
  }

  const emptyMessage =
    isFavoritesTab && favoriteTickers.length === 0 && !query.trim()
      ? 'Нет избранных'
      : 'Ничего не найдено'

  const resolveDetailsMaxHeight = useCallback(() => {
    const parentH = asideRef.current?.clientHeight ?? 0
    if (!(parentH > 0)) {
      return undefined
    }
    return Math.max(160, parentH - 180)
  }, [])

  const handleDetailsResizePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return
    }
    event.preventDefault()
    const startY = event.clientY
    const startH = detailsHeightRef.current
    const maxH = resolveDetailsMaxHeight()
    const onMove = (moveEvent: globalThis.PointerEvent) => {
      const next = clampArbDetailsCardHeight(startH + (startY - moveEvent.clientY), maxH)
      detailsHeightRef.current = next
      setDetailsHeight(next)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      saveArbDetailsCardHeight(detailsHeightRef.current)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  return (
    <aside
      ref={asideRef}
      className={cn(
        'flex min-h-0 w-[520px] shrink-0 flex-col gap-1',
        className,
      )}
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-none bg-card">
        <div className="flex shrink-0 flex-col gap-2 px-3 pt-2 pb-0">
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
            {onAddCustom ? (
              <Button
                type="button"
                size="icon-sm"
                variant="secondary"
                aria-label="Добавить спред"
                title="Добавить спред"
                onClick={() => setAddOpen(true)}
              >
                <Plus className="size-4" />
              </Button>
            ) : null}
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
          <Tabs
            value={listTab}
            onValueChange={(value) => setListTab(value as ListTab)}
            className="gap-0"
          >
            <UnderlineTabsList className="w-full justify-stretch gap-0">
              <UnderlineTabsTrigger value="spreads" className="flex-1 justify-center">
                Спреды
              </UnderlineTabsTrigger>
              <UnderlineTabsTrigger value="favorites" className="flex-1 justify-center">
                Избранное
              </UnderlineTabsTrigger>
            </UnderlineTabsList>
          </Tabs>
        </div>

        <Table
          className={cn('rounded-none', isMobile && 'table-fixed')}
          wrapperClassName={cn(
            'min-h-0 flex-1 overflow-y-auto',
            isMobile ? 'overflow-x-hidden' : 'overflow-x-auto',
          )}
          aria-label={isFavoritesTab ? 'Избранные арбитражи' : 'Арбитражи'}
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
                  {emptyMessage}
                </TableCell>
              </TableRow>
            ) : (
              sortedPairs.map((pair) => {
                const active = pair.ticker === selectedTicker
                const quote = quotes[pair.ticker]
                const bb = bbByTicker[pair.ticker]
                const favorited = favoriteSet.has(pair.ticker)
                const isCustom = customSet.has(pair.ticker)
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
                        'min-w-0 font-medium',
                        !isMobile && 'max-w-[200px]',
                      )}
                      title={pair.ticker}
                    >
                      <div className="flex min-w-0 items-center gap-1">
                        {isFavoritesTab ? (
                          <button
                            type="button"
                            className="inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:text-destructive"
                            aria-label={`Убрать ${pair.ticker} из избранного`}
                            title="Убрать из избранного"
                            onClick={(event) => {
                              event.stopPropagation()
                              removeFavorite(pair.ticker)
                            }}
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:text-yellow-500"
                            aria-label={
                              favorited
                                ? `Убрать ${pair.ticker} из избранного`
                                : `Добавить ${pair.ticker} в избранное`
                            }
                            aria-pressed={favorited}
                            onClick={(event) => {
                              event.stopPropagation()
                              toggleFavorite(pair.ticker)
                            }}
                          >
                            <Star
                              className={cn(
                                'size-3.5',
                                favorited
                                  ? 'fill-yellow-500 text-yellow-500'
                                  : 'fill-transparent',
                              )}
                            />
                          </button>
                        )}
                        <span className="min-w-0 truncate">{pair.ticker}</span>
                        {isCustom && onRemoveCustom ? (
                          <button
                            type="button"
                            className="inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:text-destructive"
                            aria-label={`Удалить кастомный спред ${pair.ticker}`}
                            title="Удалить кастомный спред"
                            onClick={(event) => {
                              event.stopPropagation()
                              onRemoveCustom(pair.ticker)
                            }}
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        ) : null}
                      </div>
                    </TableCell>
                    <QuoteCells
                      quote={quote}
                      bbDelta={bb?.delta ?? null}
                      bbTitle={formatBbDeltaTitle(bb)}
                      maDelta={bb?.maDelta ?? null}
                      maTitle={formatPotentialTitle(bb)}
                    />
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>

      {showDetails && selected ? (
        <div
          className="relative flex shrink-0 flex-col overflow-hidden rounded-none bg-card"
          style={{ height: detailsHeight }}
        >
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="Изменить высоту карточки"
            title="Потяните, чтобы изменить высоту"
            className="absolute inset-x-0 top-0 z-10 flex h-2.5 cursor-ns-resize touch-none items-center justify-center hover:bg-primary/20"
            onPointerDown={handleDetailsResizePointerDown}
          >
            <span className="h-0.5 w-10 rounded-full bg-border" />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto pt-1">
            <ArbSpreadDetailsCard
              pair={selected}
              currentSpread={quotes[selected.ticker]?.last ?? null}
            />
          </div>
        </div>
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

      {onAddCustom ? (
        <ArbInstrumentSearchDialog
          open={addOpen}
          onOpenChange={setAddOpen}
          availability={availability}
          onAddCustom={onAddCustom}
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

function formatFairRefTitle(prefix: string, fairValue: number): string {
  return `${prefix} к справедливой ${formatArbNumber(fairValue, 3)}`
}

function formatBbDeltaTitle(
  bb:
    | {
        potentialKind: 'bb' | 'fair'
        fairValue: number | null
        band: { middle: number; upper: number; lower: number } | null
      }
    | undefined,
): string | undefined {
  if (!bb) {
    return undefined
  }
  if (bb.potentialKind === 'fair' && bb.fairValue != null) {
    return formatFairRefTitle('Δ', bb.fairValue)
  }
  return formatBbTitle(bb.band)
}

function formatPotentialTitle(
  bb:
    | {
        potentialKind: 'bb' | 'fair'
        fairValue: number | null
        band: { middle: number; upper: number; lower: number } | null
      }
    | undefined,
): string | undefined {
  if (!bb) {
    return undefined
  }
  if (bb.potentialKind === 'fair' && bb.fairValue != null) {
    return formatFairRefTitle('Потенциал', bb.fairValue)
  }
  return formatBbTitle(bb.band)
}

function QuoteCells({
  quote,
  bbDelta,
  bbTitle,
  maDelta,
  maTitle,
}: {
  quote: ArbQuoteRow | undefined
  bbDelta: number | null
  bbTitle?: string
  /** Дельта % к машке BB или к fair */
  maDelta: number | null
  /** Подсказка потенциала */
  maTitle?: string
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
      <TableCell className={cn('text-right tabular-nums', maClass)} title={maTitle}>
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
