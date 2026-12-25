import { useCallback, useEffect, useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { AlorChart } from '@/components/AlorChart'
import { Button } from '@max89701/react-bybit-uikit/button'
import { Input } from '@max89701/react-bybit-uikit/input'
import { Spinner } from '@max89701/react-bybit-uikit/spinner'
import { cn } from '@/lib/utils'
import { PerpDexArbCard } from './PerpDexArbCard'
import { PerpDexOrderbookWidget } from './PerpDexOrderbookWidget'
import { enrichArbForDisplay } from './perpdex-enrich'
import { PERPDEX_ARBS_BASE_PATH } from './perpdex-direct-md'
import { arbLegChartInstrument } from './perpdex-normalize'
import {
  arbPairFromPerpDexSlug,
  buildPerpDexPairPath,
  findPerpDexArbBySlug,
  parseArbPairReadableSlug,
  perpDexArbMatchesSlug,
  perpDexArbStorageKey,
} from './perpdex-slug'
import {
  readPerpDexArbsExcluded,
  readPerpDexArbsFavorites,
  readPerpDexArbsSettings,
  writePerpDexArbsExcluded,
  writePerpDexArbsFavorites,
  writePerpDexArbsSettings,
  type PerpDexArbsSettings,
} from './perpdex-storage'
import { SortType, type PerpDexArbPair } from './perpdex-types'
import { isPerpDexArbVenuesEnabled, isPerpDexExchangeEnabled, PERPDEX_VENUES } from './perpdex-venues'
import { usePerpDexArbList } from './usePerpDexArbList'

/**
 * Страница арбитражей PerpDEX: список DEX↔DEX, график спреда и два стакана.
 * Площадки: Hyperliquid, EdgeX, Aster.
 */
export function PerpDexArbsPage() {
  const navigate = useNavigate()
  const { pairSlug } = useParams<{ pairSlug?: string }>()
  const [settings, setSettings] = useState<PerpDexArbsSettings>(() => readPerpDexArbsSettings())
  const [favoriteKeys, setFavoriteKeys] = useState<string[]>(() => readPerpDexArbsFavorites())
  const [excludedTickers, setExcludedTickers] = useState<string[]>(() => readPerpDexArbsExcluded())
  const [showFavorites, setShowFavorites] = useState(false)
  const [selectedArb, setSelectedArb] = useState<PerpDexArbPair | null>(null)

  const selectedArbKey = selectedArb ? perpDexArbStorageKey(selectedArb) : null
  const { allArbs, enrichedArbs, fundingMap, venueErrors, loading } = usePerpDexArbList(
    settings,
    selectedArbKey,
    excludedTickers,
  )

  const persistSettings = useCallback((next: PerpDexArbsSettings) => {
    setSettings(next)
    writePerpDexArbsSettings(next)
  }, [])

  useEffect(() => {
    document.title = 'PerpDex — LI Screener'
  }, [])

  const slugVenuesDisabled = useMemo(() => {
    if (!pairSlug) {
      return false
    }
    const parsed = parseArbPairReadableSlug(pairSlug)
    if (!parsed) {
      return false
    }
    return (
      !isPerpDexExchangeEnabled(parsed.leftExchange, settings.enabledExchanges) ||
      !isPerpDexExchangeEnabled(parsed.rightExchange, settings.enabledExchanges)
    )
  }, [pairSlug, settings.enabledExchanges])

  useEffect(() => {
    if (!pairSlug || slugVenuesDisabled) {
      return
    }
    const provisional = arbPairFromPerpDexSlug(pairSlug)
    if (!provisional) {
      return
    }
    setSelectedArb((current) => {
      if (current && perpDexArbMatchesSlug(current, pairSlug)) {
        return current
      }
      return provisional
    })
  }, [pairSlug, slugVenuesDisabled])

  useEffect(() => {
    if (!pairSlug || allArbs.length === 0) {
      return
    }
    const found = findPerpDexArbBySlug(allArbs, pairSlug)
    if (!found || !isPerpDexArbVenuesEnabled(found, settings.enabledExchanges)) {
      return
    }
    setSelectedArb((current) => {
      if (!current || perpDexArbStorageKey(current) !== perpDexArbStorageKey(found)) {
        return found
      }
      if (
        current.left.last !== found.left.last ||
        current.right.last !== found.right.last ||
        current.ratio !== found.ratio ||
        current.left.quoteSymbol !== found.left.quoteSymbol ||
        current.right.quoteSymbol !== found.right.quoteSymbol ||
        current.left.volume24hUsdt !== found.left.volume24hUsdt ||
        current.right.volume24hUsdt !== found.right.volume24hUsdt
      ) {
        return found
      }
      return current
    })
  }, [allArbs, pairSlug, settings.enabledExchanges])

  const selectedVenuesEnabled = selectedArb != null && isPerpDexArbVenuesEnabled(selectedArb, settings.enabledExchanges)

  useEffect(() => {
    if (slugVenuesDisabled || (selectedArb && !selectedVenuesEnabled)) {
      const first = enrichedArbs[0]
      if (first) {
        setSelectedArb(first)
        navigate(buildPerpDexPairPath(first), { replace: true })
        return
      }
      setSelectedArb(null)
      navigate(PERPDEX_ARBS_BASE_PATH, { replace: true })
      return
    }
    if (pairSlug || selectedArb || enrichedArbs.length === 0) {
      return
    }
    const first = enrichedArbs[0]
    if (!first) {
      return
    }
    setSelectedArb(first)
    navigate(buildPerpDexPairPath(first), { replace: true })
  }, [enrichedArbs, navigate, pairSlug, selectedArb, selectedVenuesEnabled, slugVenuesDisabled])

  const handleSelectArb = useCallback(
    (arb: PerpDexArbPair) => {
      setSelectedArb(arb)
      navigate(buildPerpDexPairPath(arb))
    },
    [navigate],
  )

  const toggleFavorite = useCallback((key: string) => {
    setFavoriteKeys((prev) => {
      const next = prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
      writePerpDexArbsFavorites(next)
      return next
    })
  }, [])

  const hideTicker = useCallback((ticker: string) => {
    setExcludedTickers((prev) => {
      if (prev.includes(ticker)) return prev
      const next = [...prev, ticker]
      writePerpDexArbsExcluded(next)
      return next
    })
  }, [])

  const isFavorite = useCallback((key: string) => favoriteKeys.includes(key), [favoriteKeys])

  const visibleArbs = useMemo(() => {
    if (!showFavorites) {
      return enrichedArbs
    }
    return allArbs
      .filter(
        (arb) =>
          favoriteKeys.includes(perpDexArbStorageKey(arb)) &&
          isPerpDexArbVenuesEnabled(arb, settings.enabledExchanges) &&
          !excludedTickers.includes(arb.ticker),
      )
      .map((arb) => enrichArbForDisplay(arb, fundingMap, selectedArbKey))
  }, [allArbs, enrichedArbs, excludedTickers, favoriteKeys, fundingMap, selectedArbKey, settings.enabledExchanges, showFavorites])

  const chartArb = selectedVenuesEnabled ? selectedArb : null

  const selectedEnriched = useMemo(() => {
    if (!chartArb) {
      return null
    }
    return enrichArbForDisplay(chartArb, fundingMap, selectedArbKey)
  }, [chartArb, fundingMap, selectedArbKey])

  const chartSymbol = useMemo(() => {
    if (!chartArb) return ''
    const left = arbLegChartInstrument(chartArb.left, chartArb.ticker)
    const right = arbLegChartInstrument(chartArb.right, chartArb.ticker)
    return `${left}/${right}`
  }, [chartArb])

  const orderbookLegs = chartArb ? [chartArb.left, chartArb.right] : []
  const venueErrorText = venueErrors.map((row) => `${row.venue}: ${row.error}`).join(' · ')

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <div className="text-sm font-medium">PerpDex</div>
        <div className="text-xs text-muted-foreground">{PERPDEX_VENUES.map((venue) => venue.label).join(' · ')}</div>
        {venueErrorText ? <div className="text-xs text-destructive">{venueErrorText}</div> : null}
      </div>
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside className="flex min-h-0 w-[360px] shrink-0 flex-col overflow-hidden border-r border-border">
          <div className="flex shrink-0 flex-col gap-2 p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={settings.listSearch}
                onChange={(event) => persistSettings({ ...settings, listSearch: event.target.value })}
                placeholder="Тикер или биржа"
                className="h-8 pl-7"
              />
            </div>
            <div className="flex flex-wrap gap-1">
              <Button
                size="sm"
                variant={settings.sortType === SortType.Spread ? 'default' : 'outline'}
                onClick={() => persistSettings({ ...settings, sortType: SortType.Spread })}
              >
                Спред
              </Button>
              <Button
                size="sm"
                variant={settings.sortType === SortType.Funding ? 'default' : 'outline'}
                onClick={() => persistSettings({ ...settings, sortType: SortType.Funding })}
              >
                Фандинг
              </Button>
              <Button size="sm" variant={showFavorites ? 'default' : 'outline'} onClick={() => setShowFavorites((value) => !value)}>
                Избранное
              </Button>
              {excludedTickers.length > 0 ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setExcludedTickers([])
                    writePerpDexArbsExcluded([])
                  }}
                >
                  Показать скрытые
                </Button>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                Мин. спред, %
                <Input
                  type="number"
                  className="h-7 w-20"
                  value={settings.minSpread}
                  onChange={(event) => persistSettings({ ...settings, minSpread: Number(event.target.value) || 0 })}
                />
              </label>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                Объём 24ч, USDT
                <Input
                  type="number"
                  min={0}
                  step={1000}
                  className="h-7 w-24"
                  placeholder="от"
                  value={Number.isFinite(settings.volumeMin) ? settings.volumeMin : ''}
                  onChange={(event) => {
                    const raw = event.target.value
                    if (raw === '') {
                      persistSettings({ ...settings, volumeMin: Number.NEGATIVE_INFINITY })
                      return
                    }
                    const next = Number(raw)
                    if (Number.isFinite(next)) {
                      persistSettings({ ...settings, volumeMin: next })
                    }
                  }}
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-1">
              {PERPDEX_VENUES.map((venue) => {
                const on = settings.enabledExchanges.some((item) => item.toUpperCase() === venue.exchange.toUpperCase())
                return (
                  <button
                    key={venue.id}
                    type="button"
                    className={cn(
                      'rounded border px-1.5 py-0.5 text-[11px]',
                      on ? 'border-primary bg-primary/10' : 'border-border text-muted-foreground',
                    )}
                    onClick={() => {
                      const next = on
                        ? settings.enabledExchanges.filter((item) => item.toUpperCase() !== venue.exchange.toUpperCase())
                        : [...settings.enabledExchanges, venue.exchange]
                      persistSettings({ ...settings, enabledExchanges: next })
                    }}
                  >
                    {venue.label}
                  </button>
                )
              })}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {loading ? (
              <div className="flex justify-center py-8">
                <Spinner className="size-6" />
              </div>
            ) : visibleArbs.length === 0 ? (
              <div className="px-3 py-6 text-sm text-muted-foreground">Нет пар по текущим фильтрам</div>
            ) : (
              visibleArbs.map((arb) => (
                <PerpDexArbCard
                  key={perpDexArbStorageKey(arb)}
                  arb={arb}
                  onSelect={handleSelectArb}
                  isFavorite={isFavorite}
                  getArbPairKey={perpDexArbStorageKey}
                  toggleFavorite={toggleFavorite}
                  onHideTicker={hideTicker}
                />
              ))
            )}
          </div>
        </aside>
        <section className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
          {chartArb && selectedEnriched ? (
            <>
              <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border px-3 py-1.5 text-xs">
                  <span className="text-sm font-medium">{chartArb.ticker}</span>
                  <span className={selectedEnriched.spread > 0 ? 'text-emerald-400' : 'text-destructive'}>
                    {selectedEnriched.spread > 0 ? '+' : ''}
                    {selectedEnriched.spread.toFixed(2)}%
                  </span>
                  <span className="text-muted-foreground">
                    {chartArb.left.exchange} {chartArb.left.last} / {chartArb.right.exchange} {chartArb.right.last}
                  </span>
                  <span>
                    фандинг{' '}
                    {Number.isFinite(selectedEnriched.funding) ? `${selectedEnriched.funding.toFixed(4)}%` : '—'}
                  </span>
                  <button
                    type="button"
                    className="text-muted-foreground hover:text-foreground"
                    onClick={() => toggleFavorite(perpDexArbStorageKey(chartArb))}
                  >
                    {isFavorite(perpDexArbStorageKey(chartArb)) ? '★ избранное' : '☆ в избранное'}
                  </button>
                </div>
                <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
                  <AlorChart
                    symbol={chartSymbol}
                    height="100%"
                    showWidgetBar={false}
                    layoutNamespace="perpdex"
                    loadLastChart={false}
                  />
                </div>
              </div>
              <div className="flex min-h-0 w-80 shrink-0 flex-col overflow-hidden border-l border-border">
                {orderbookLegs.map((leg) => (
                  <div key={`${leg.exchange}:${leg.quoteSymbol ?? ''}`} className="min-h-0 min-w-0 flex-1 overflow-hidden">
                    <PerpDexOrderbookWidget exchange={leg.exchange} ticker={chartArb.ticker} quoteSymbol={leg.quoteSymbol} />
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">Выберите пару в списке</div>
          )}
        </section>
      </div>
    </div>
  )
}
