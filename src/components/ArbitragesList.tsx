import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Plus, Search, Settings2, Star, Trash2 } from 'lucide-react'
import {
  applyCompositeLegSymbol,
  resolveCompositeLegEdit,
} from '@/arbitrages/arb-custom-spread-input'
import {
  buildArbLegCatalog,
  filterArbLegCatalog,
  looksLikeExternalArbLegQuery,
} from '@/arbitrages/arb-leg-catalog'
import {
  loadArbListFavorites,
  saveArbListFavorites,
} from '@/arbitrages/arb-list-favorites-storage'
import {
  getArbPairs,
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
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Tabs } from '@/components/ui/tabs'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { UnderlineTabsList, UnderlineTabsTrigger } from '@/components/ui/underline-tabs'
import { cn } from '@/lib/utils'
import {
  searchMoexInstrumentsByContains,
  type MoexInstrumentSearchHit,
} from '@/pages/TradesPage/search-moex-instruments'
import { useIsMobile } from '@/useIsMobile'

/** Колонки сортировки списка. */
type SortKey = 'ticker' | 'last' | 'changePercent' | 'bbDelta' | 'maDelta'
/** Направление сортировки. */
type SortDir = 'asc' | 'desc'
/** Вкладка списка: все спреды / избранное. */
type ListTab = 'spreads' | 'favorites'
/** Подсказка автокомплита в диалоге добавления. */
type AddSuggestion =
  | { kind: 'spread'; ticker: string; subtitle: string }
  | { kind: 'leg'; symbol: string; subtitle: string }

/** Debounce поиска MOEX в диалоге кастомного спреда. */
const ADD_SEARCH_DEBOUNCE_MS = 300
/** Лимит подсказок спредов / ног. */
const ADD_SUGGESTION_LIMIT = 8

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
  const [addTicker, setAddTicker] = useState('')
  const [addError, setAddError] = useState<string | null>(null)
  const [legHits, setLegHits] = useState<MoexInstrumentSearchHit[]>([])
  const [legSearchLoading, setLegSearchLoading] = useState(false)
  const [suggestIndex, setSuggestIndex] = useState(-1)
  const [suggestRect, setSuggestRect] = useState<{
    top: number
    left: number
    width: number
  } | null>(null)
  const [sortKey, setSortKey] = useState<SortKey>('maDelta')
  const [sortDir, setSortDir] = useState<SortDir>('desc')
  const legSearchRequestIdRef = useRef(0)
  const addInputRef = useRef<HTMLInputElement | null>(null)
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
  const addLegEdit = useMemo(() => resolveCompositeLegEdit(addTicker), [addTicker])
  const catalogPairs = useMemo(() => getArbPairs(availability), [availability])
  const legCatalog = useMemo(() => buildArbLegCatalog(catalogPairs), [catalogPairs])
  const spreadSuggestions = useMemo(() => {
    const q = addTicker.trim().toLowerCase()
    if (q.length < 1) {
      return [] as Extract<AddSuggestion, { kind: 'spread' }>[]
    }
    const out: Extract<AddSuggestion, { kind: 'spread' }>[] = []
    const seen = new Set<string>()
    for (const pair of catalogPairs) {
      const ticker = pair.ticker
      if (seen.has(ticker)) {
        continue
      }
      const haystack = `${ticker} ${pair.label} ${pair.description}`.toLowerCase()
      if (!haystack.includes(q)) {
        continue
      }
      seen.add(ticker)
      out.push({
        kind: 'spread',
        ticker,
        subtitle: pair.description || pair.label,
      })
      if (out.length >= ADD_SUGGESTION_LIMIT) {
        break
      }
    }
    return out
  }, [addTicker, catalogPairs])
  const venueLegSuggestions = useMemo(() => {
    const needle = addLegEdit.searchQuery
    if (needle.trim().length < 1) {
      return [] as Extract<AddSuggestion, { kind: 'leg' }>[]
    }
    return filterArbLegCatalog(legCatalog, needle, ADD_SUGGESTION_LIMIT, {
      externalOnly: true,
    }).map(
      (entry): Extract<AddSuggestion, { kind: 'leg' }> => ({
        kind: 'leg',
        symbol: entry.code,
        subtitle: entry.venue,
      }),
    )
  }, [addLegEdit.searchQuery, legCatalog])
  const moexLegSuggestions = useMemo(() => {
    const needle = addLegEdit.searchQuery.toLowerCase()
    if (needle.length < 1) {
      return [] as Extract<AddSuggestion, { kind: 'leg' }>[]
    }
    const venueCodes = new Set(
      venueLegSuggestions.map((item) => item.symbol.toUpperCase()),
    )
    return legHits
      .slice(0, ADD_SUGGESTION_LIMIT)
      .filter((hit) => !venueCodes.has(hit.symbol.toUpperCase()))
      .map(
        (hit): Extract<AddSuggestion, { kind: 'leg' }> => ({
          kind: 'leg',
          symbol: hit.symbol,
          subtitle: `${hit.shortname}${hit.type ? ` · ${hit.type}` : ''} · MOEX`,
        }),
      )
  }, [addLegEdit.searchQuery, legHits, venueLegSuggestions])
  const addSuggestions = useMemo(
    (): AddSuggestion[] => [
      ...spreadSuggestions,
      ...venueLegSuggestions,
      ...moexLegSuggestions,
    ],
    [spreadSuggestions, venueLegSuggestions, moexLegSuggestions],
  )
  const showAddSuggestions =
    addOpen &&
    addLegEdit.searchQuery.length > 0 &&
    (legSearchLoading || addSuggestions.length > 0)

  useEffect(() => {
    saveArbListFavorites(favoriteTickers)
  }, [favoriteTickers])

  useEffect(() => {
    if (!addOpen) {
      setLegHits([])
      setLegSearchLoading(false)
      setSuggestIndex(-1)
      return
    }
    const query = addLegEdit.searchQuery
    if (query.length < 1) {
      setLegHits([])
      setLegSearchLoading(false)
      setSuggestIndex(-1)
      return
    }
    if (looksLikeExternalArbLegQuery(query)) {
      setLegHits([])
      setLegSearchLoading(false)
      return
    }
    setLegSearchLoading(true)
    const requestId = ++legSearchRequestIdRef.current
    const timer = window.setTimeout(() => {
      void searchMoexInstrumentsByContains(query, 24)
        .then((rows) => {
          if (requestId !== legSearchRequestIdRef.current) {
            return
          }
          setLegHits(rows)
        })
        .catch(() => {
          if (requestId !== legSearchRequestIdRef.current) {
            return
          }
          setLegHits([])
        })
        .finally(() => {
          if (requestId !== legSearchRequestIdRef.current) {
            return
          }
          setLegSearchLoading(false)
        })
    }, ADD_SEARCH_DEBOUNCE_MS)
    return () => {
      window.clearTimeout(timer)
    }
  }, [addOpen, addLegEdit.searchQuery])

  useEffect(() => {
    setSuggestIndex(-1)
  }, [addTicker, addOpen])

  useLayoutEffect(() => {
    if (!showAddSuggestions) {
      setSuggestRect(null)
      return
    }
    const updateRect = () => {
      const el = addInputRef.current
      if (!el) {
        setSuggestRect(null)
        return
      }
      const rect = el.getBoundingClientRect()
      setSuggestRect({
        top: rect.bottom + 4,
        left: rect.left,
        width: rect.width,
      })
    }
    updateRect()
    window.addEventListener('resize', updateRect)
    window.addEventListener('scroll', updateRect, true)
    return () => {
      window.removeEventListener('resize', updateRect)
      window.removeEventListener('scroll', updateRect, true)
    }
  }, [showAddSuggestions, addTicker, addSuggestions.length, legSearchLoading])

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

  const resetAddDialog = () => {
    setAddTicker('')
    setAddError(null)
    setLegHits([])
    setLegSearchLoading(false)
    setSuggestIndex(-1)
  }

  const applyAddSuggestion = (suggestion: AddSuggestion) => {
    if (suggestion.kind === 'spread') {
      setAddTicker(suggestion.ticker)
    } else {
      setAddTicker(applyCompositeLegSymbol(addTicker, suggestion.symbol))
    }
    setAddError(null)
    setSuggestIndex(-1)
  }

  const submitAddCustom = () => {
    if (!onAddCustom) {
      return
    }
    const trimmed = addTicker.trim()
    if (!trimmed) {
      setAddError('Введите тикер спреда')
      return
    }
    const error = onAddCustom(trimmed)
    if (error) {
      setAddError(error)
      return
    }
    resetAddDialog()
    setAddOpen(false)
  }

  const emptyMessage =
    isFavoritesTab && favoriteTickers.length === 0 && !query.trim()
      ? 'Нет избранных'
      : 'Ничего не найдено'

  return (
    <aside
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
                onClick={() => {
                  setAddError(null)
                  setAddOpen(true)
                }}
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

      <Dialog
        open={addOpen}
        onOpenChange={(open) => {
          setAddOpen(open)
          if (!open) {
            resetAddDialog()
          }
        }}
      >
        <DialogContent
          className="sm:max-w-md"
          onPointerDownOutside={(event) => {
            const target = event.target
            if (target instanceof Element && target.closest('[data-arb-add-suggestions]')) {
              event.preventDefault()
            }
          }}
          onInteractOutside={(event) => {
            const target = event.target
            if (target instanceof Element && target.closest('[data-arb-add-suggestions]')) {
              event.preventDefault()
            }
          }}
          onFocusOutside={(event) => {
            const target = event.target
            if (target instanceof Element && target.closest('[data-arb-add-suggestions]')) {
              event.preventDefault()
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>Добавить спред</DialogTitle>
            <DialogDescription>
              Тикер композита: ноги через /, множитель через * — например SI-12.26/EU-12.26,
              GOLD-12.26/BINANCE:XAUUSDT. Подсказки — спреды, CEX/forex и MOEX.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-3">
            <Input
              ref={addInputRef}
              value={addTicker}
              onChange={(event) => {
                setAddTicker(event.target.value)
                if (addError) {
                  setAddError(null)
                }
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown' && addSuggestions.length > 0) {
                  event.preventDefault()
                  setSuggestIndex((prev) =>
                    prev < addSuggestions.length - 1 ? prev + 1 : 0,
                  )
                  return
                }
                if (event.key === 'ArrowUp' && addSuggestions.length > 0) {
                  event.preventDefault()
                  setSuggestIndex((prev) =>
                    prev <= 0 ? addSuggestions.length - 1 : prev - 1,
                  )
                  return
                }
                if (event.key === 'Escape' && showAddSuggestions) {
                  event.preventDefault()
                  setSuggestIndex(-1)
                  setLegHits([])
                  return
                }
                if (event.key === 'Enter') {
                  event.preventDefault()
                  if (suggestIndex >= 0 && addSuggestions[suggestIndex]) {
                    applyAddSuggestion(addSuggestions[suggestIndex]!)
                    return
                  }
                  submitAddCustom()
                }
              }}
              placeholder="SI-12.26/CNY-12.26"
              aria-label="Тикер спреда"
              aria-invalid={addError != null}
              aria-autocomplete="list"
              aria-expanded={showAddSuggestions}
              autoComplete="off"
              autoFocus
            />
            {addError ? (
              <p className="text-sm text-destructive" role="alert">
                {addError}
              </p>
            ) : null}
            <DialogFooter className="pt-1">
              <Button type="button" variant="secondary" onClick={() => setAddOpen(false)}>
                Отмена
              </Button>
              <Button type="button" onClick={submitAddCustom}>
                Добавить
              </Button>
            </DialogFooter>
          </DialogBody>
        </DialogContent>
      </Dialog>

      {showAddSuggestions && suggestRect
        ? createPortal(
            <div
              data-arb-add-suggestions=""
              className="fixed z-[80] max-h-64 overflow-auto rounded border border-border bg-popover shadow-md"
              style={{
                top: suggestRect.top,
                left: suggestRect.left,
                width: suggestRect.width,
              }}
              role="listbox"
              aria-label="Подсказки тикеров"
            >
              {legSearchLoading ? (
                <div className="px-3 py-2 text-xs text-muted-foreground">Поиск…</div>
              ) : null}
              {spreadSuggestions.length > 0 ? (
                <div className="px-3 pt-2 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                  Спреды
                </div>
              ) : null}
              {spreadSuggestions.map((suggestion, index) => {
                const active = index === suggestIndex
                return (
                  <button
                    key={`spread:${suggestion.ticker}`}
                    type="button"
                    role="option"
                    aria-selected={active}
                    className={cn(
                      'flex w-full flex-col gap-0.5 px-3 py-2 text-left text-sm hover:bg-accent',
                      'focus-visible:bg-accent focus-visible:outline-none',
                      active && 'bg-accent',
                    )}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => applyAddSuggestion(suggestion)}
                  >
                    <span className="font-medium tabular-nums">{suggestion.ticker}</span>
                    {suggestion.subtitle ? (
                      <span className="truncate text-xs text-muted-foreground">
                        {suggestion.subtitle}
                      </span>
                    ) : null}
                  </button>
                )
              })}
              {venueLegSuggestions.length > 0 ? (
                <div className="px-3 pt-2 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                  Площадки
                </div>
              ) : null}
              {venueLegSuggestions.map((suggestion, index) => {
                const flatIndex = spreadSuggestions.length + index
                const active = flatIndex === suggestIndex
                return (
                  <button
                    key={`venue:${suggestion.symbol}`}
                    type="button"
                    role="option"
                    aria-selected={active}
                    className={cn(
                      'flex w-full flex-col gap-0.5 px-3 py-2 text-left text-sm hover:bg-accent',
                      'focus-visible:bg-accent focus-visible:outline-none',
                      active && 'bg-accent',
                    )}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => applyAddSuggestion(suggestion)}
                  >
                    <span className="font-medium tabular-nums">{suggestion.symbol}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {suggestion.subtitle}
                    </span>
                  </button>
                )
              })}
              {moexLegSuggestions.length > 0 ? (
                <div className="px-3 pt-2 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                  MOEX
                </div>
              ) : null}
              {moexLegSuggestions.map((suggestion, index) => {
                const flatIndex =
                  spreadSuggestions.length + venueLegSuggestions.length + index
                const active = flatIndex === suggestIndex
                return (
                  <button
                    key={`moex:${suggestion.symbol}`}
                    type="button"
                    role="option"
                    aria-selected={active}
                    className={cn(
                      'flex w-full flex-col gap-0.5 px-3 py-2 text-left text-sm hover:bg-accent',
                      'focus-visible:bg-accent focus-visible:outline-none',
                      active && 'bg-accent',
                    )}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => applyAddSuggestion(suggestion)}
                  >
                    <span className="font-medium tabular-nums">{suggestion.symbol}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {suggestion.subtitle}
                    </span>
                  </button>
                )
              })}
              {!legSearchLoading && addSuggestions.length === 0 ? (
                <div className="px-3 py-2 text-xs text-muted-foreground">Ничего не найдено</div>
              ) : null}
            </div>,
            document.body,
          )
        : null}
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
