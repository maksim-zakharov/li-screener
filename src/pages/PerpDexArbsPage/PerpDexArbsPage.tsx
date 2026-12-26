import { useCallback, useEffect, useMemo, useState } from 'react'
import { Layers, LineChart, List, Star } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { MobileBottomNav, MobileBottomNavItem } from '@/components/ui/mobile-bottom-nav'
import { PerpDexArbListPanel } from './PerpDexArbListPanel'
import { PerpDexChartSection } from './PerpDexChartSection'
import { PerpDexOrderbooksSection } from './PerpDexOrderbooksSection'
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
import type { PerpDexArbPair } from './perpdex-types'
import { isPerpDexArbVenuesEnabled, isPerpDexExchangeEnabled, listPerpDexVenues } from './perpdex-venues'
import { usePerpDexArbList } from './usePerpDexArbList'
import { usePerpDexCompactLayout } from './usePerpDexCompactLayout'

/** Вкладки мобильного меню PerpDex. */
type PerpDexMobileTab = 'list' | 'favorites' | 'chart' | 'orderbook'

/**
 * Страница арбитражей PerpDEX: список DEX↔DEX, график спреда и два стакана.
 * Площадки: Hyperliquid, EdgeX, Aster.
 */
export function PerpDexArbsPage() {
  const navigate = useNavigate()
  const { pairSlug } = useParams<{ pairSlug?: string }>()
  const { compact, landscape } = usePerpDexCompactLayout()
  const [settings, setSettings] = useState<PerpDexArbsSettings>(() => readPerpDexArbsSettings())
  const [favoriteKeys, setFavoriteKeys] = useState<string[]>(() => readPerpDexArbsFavorites())
  const [excludedTickers, setExcludedTickers] = useState<string[]>(() => readPerpDexArbsExcluded())
  const [showFavorites, setShowFavorites] = useState(false)
  const [selectedArb, setSelectedArb] = useState<PerpDexArbPair | null>(null)
  const [mobileTab, setMobileTab] = useState<PerpDexMobileTab>(() => (pairSlug ? 'chart' : 'list'))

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

  const handleSelectArbMobile = useCallback(
    (arb: PerpDexArbPair) => {
      handleSelectArb(arb)
      setMobileTab('chart')
    },
    [handleSelectArb],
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

  const clearExcluded = useCallback(() => {
    setExcludedTickers([])
    writePerpDexArbsExcluded([])
  }, [])

  const isFavorite = useCallback((key: string) => favoriteKeys.includes(key), [favoriteKeys])

  const listShowsFavorites = compact ? mobileTab === 'favorites' : showFavorites

  const visibleArbs = useMemo(() => {
    if (!listShowsFavorites) {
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
  }, [
    allArbs,
    enrichedArbs,
    excludedTickers,
    favoriteKeys,
    fundingMap,
    listShowsFavorites,
    selectedArbKey,
    settings.enabledExchanges,
  ])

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
  const venuesLabel = listPerpDexVenues()
    .map((venue) => venue.label)
    .join(' · ')
  const chartFavorite = chartArb != null && isFavorite(perpDexArbStorageKey(chartArb))
  const emptyPairText = 'Выберите пару в списке'

  const toggleChartFavorite = () => {
    if (!chartArb) {
      return
    }
    toggleFavorite(perpDexArbStorageKey(chartArb))
  }

  const listPanel = (
    <PerpDexArbListPanel
      settings={settings}
      onSettingsChange={persistSettings}
      showFavorites={listShowsFavorites}
      onToggleFavorites={() => setShowFavorites((value) => !value)}
      hideFavoritesToggle={compact}
      excludedTickers={excludedTickers}
      onClearExcluded={clearExcluded}
      loading={loading}
      visibleArbs={visibleArbs}
      onSelect={compact ? handleSelectArbMobile : handleSelectArb}
      isFavorite={isFavorite}
      toggleFavorite={toggleFavorite}
      onHideTicker={hideTicker}
      compact={compact}
      dense={compact && landscape}
    />
  )

  const chartSection =
    chartArb && selectedEnriched ? (
      <PerpDexChartSection
        chartArb={chartArb}
        selectedEnriched={selectedEnriched}
        chartSymbol={chartSymbol}
        favorite={chartFavorite}
        onToggleFavorite={toggleChartFavorite}
        compact={compact}
      />
    ) : (
      <div className="flex flex-1 items-center justify-center px-4 text-center text-sm text-muted-foreground">
        {emptyPairText}
      </div>
    )

  const orderbooksSection = chartArb ? (
    <PerpDexOrderbooksSection chartArb={chartArb} orderbookLegs={orderbookLegs} sideBySide={compact && landscape} />
  ) : (
    <div className="flex flex-1 items-center justify-center px-4 text-center text-sm text-muted-foreground">
      {emptyPairText}
    </div>
  )

  if (compact) {
    const showList = mobileTab === 'list' || mobileTab === 'favorites'
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
        {venueErrorText ? (
          <div className="shrink-0 truncate border-b border-border px-3 py-1 text-xs text-destructive">{venueErrorText}</div>
        ) : null}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {showList ? listPanel : null}
          {mobileTab === 'chart' ? chartSection : null}
          {mobileTab === 'orderbook' ? orderbooksSection : null}
        </div>
        <MobileBottomNav>
          <MobileBottomNavItem
            active={mobileTab === 'list'}
            icon={<List className="h-5 w-5 shrink-0" />}
            label="Список"
            onClick={() => setMobileTab('list')}
          />
          <MobileBottomNavItem
            active={mobileTab === 'favorites'}
            icon={<Star className="h-5 w-5 shrink-0" />}
            label="Избранное"
            onClick={() => setMobileTab('favorites')}
          />
          <MobileBottomNavItem
            active={mobileTab === 'chart'}
            icon={<LineChart className="h-5 w-5 shrink-0" />}
            label="График"
            onClick={() => setMobileTab('chart')}
          />
          <MobileBottomNavItem
            active={mobileTab === 'orderbook'}
            icon={<Layers className="h-5 w-5 shrink-0" />}
            label="Стакан"
            onClick={() => setMobileTab('orderbook')}
          />
        </MobileBottomNav>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <div className="text-sm font-medium">PerpDex</div>
        <div className="text-xs text-muted-foreground">{venuesLabel}</div>
        {venueErrorText ? <div className="text-xs text-destructive">{venueErrorText}</div> : null}
      </div>
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside className="flex min-h-0 w-[360px] shrink-0 flex-col overflow-hidden border-r border-border">{listPanel}</aside>
        <section className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
          {chartArb && selectedEnriched ? (
            <>
              {chartSection}
              <div className="flex min-h-0 w-80 shrink-0 flex-col overflow-hidden border-l border-border">
                <PerpDexOrderbooksSection chartArb={chartArb} orderbookLegs={orderbookLegs} dividers={false} />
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
