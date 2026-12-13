import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeftRight, Briefcase, Calculator, LineChart } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import {
  ARB_ALWAYS_ON_FILTERS,
  DEFAULT_ARB_FILTERS,
  DEFAULT_ARB_PAIR,
  getArbPairs,
  getArbPairsByFilters,
  resolveArbFilterId,
  type ArbFilterId,
  type ArbForexAvailability,
  type ArbPair,
} from '@/arbitrages/arb-pairs'
import { loadArbPositions } from '@/arbitrages/arb-positions'
import { useArbQuotes } from '@/arbitrages/useArbQuotes'
import {
  hasMetatraderSession,
  loadMetatraderBroker,
  MT5_SETTINGS_CHANGED_EVENT,
} from '@/api/metatrader.api'
import {
  hasVantageSession,
  VANTAGE_SETTINGS_CHANGED_EVENT,
} from '@/api/vantage.api'
import { AlorChart } from '@/components/AlorChart'
import { ArbitragesList } from '@/components/ArbitragesList'
import { ArbPositionsPanel } from '@/components/ArbPositionsPanel'
import { ArbSpreadDetailsCard } from '@/components/ArbSpreadDetailsCard'
import { MobileBottomNav, MobileBottomNavItem } from '@/components/ui/mobile-bottom-nav'
import { isTauriShell } from '@/tauri/is-tauri-shell'
import { useIsMobile } from '@/useIsMobile'

/** Query-параметр выбранного спреда. */
const TICKER_QUERY = 'ticker'

/** Вкладки мобильного меню арбитражей. */
type ArbMobileTab = 'chart' | 'table' | 'positions' | 'calculator'

/** Доступность forex-плашек: FXPRO в Tauri; Alfa/BCS — MT5; Vantage — после login. */
function resolveForexAvailability(): ArbForexAvailability {
  const mtLoggedIn = hasMetatraderSession()
  const mtBroker = loadMetatraderBroker()
  return {
    fxpro: isTauriShell(),
    alfafx: mtLoggedIn && mtBroker === 'alfaforex',
    bcsfx: mtLoggedIn && mtBroker === 'bcsforex',
    vantage: isTauriShell() && hasVantageSession(),
    gerchik: mtLoggedIn && mtBroker === 'gerchik',
  }
}

/**
 * Пара по ticker/id из query; неизвестный → default.
 */
function resolvePairFromQuery(raw: string | null, availability: ArbForexAvailability): ArbPair {
  const value = raw?.trim()
  if (!value) {
    return DEFAULT_ARB_PAIR
  }
  const all = getArbPairs(availability)
  return all.find((pair) => pair.ticker === value || pair.id === value) ?? DEFAULT_ARB_PAIR
}

/**
 * Арбитражи: десктоп — график + список; мобилка — табы График / Спреды / Позиции / Калькулятор.
 * Выбранный спред — в query `?ticker=…` (HashRouter: `/#/arbitrages?ticker=…`).
 */
export function ArbitragesPage() {
  const isMobile = useIsMobile()
  const [forexAvailability, setForexAvailability] = useState<ArbForexAvailability>(
    () => resolveForexAvailability(),
  )
  const allPairs = useMemo(() => getArbPairs(forexAvailability), [forexAvailability])
  const [mobileTab, setMobileTab] = useState<ArbMobileTab>('chart')
  const [filters, setFilters] = useState<Set<ArbFilterId>>(
    () => new Set(DEFAULT_ARB_FILTERS),
  )
  const [searchParams, setSearchParams] = useSearchParams()
  const selected = useMemo(
    () => resolvePairFromQuery(searchParams.get(TICKER_QUERY), forexAvailability),
    [searchParams, forexAvailability],
  )
  const visiblePairs = useMemo(
    () => getArbPairsByFilters(filters, forexAvailability),
    [filters, forexAvailability],
  )
  /**
   * Quotes только для открытого списка (+ выбранный спред и тикеры позиций).
   * Раньше ARB_PAIRS подписывал forex+stocks сразу.
   */
  const quotePairs = useMemo(() => {
    const byTicker = new Map<string, ArbPair>()
    for (const pair of visiblePairs) {
      byTicker.set(pair.ticker, pair)
    }
    byTicker.set(selected.ticker, selected)
    for (const pos of loadArbPositions()) {
      if (byTicker.has(pos.ticker)) {
        continue
      }
      const pair = allPairs.find((item) => item.ticker === pos.ticker)
      if (pair) {
        byTicker.set(pair.ticker, pair)
      }
    }
    return [...byTicker.values()]
  }, [visiblePairs, selected, allPairs])
  const quotes = useArbQuotes(quotePairs)

  /** Обновить плашки после логина/логаута MT5 / Vantage. */
  useEffect(() => {
    const refresh = () => setForexAvailability(resolveForexAvailability())
    window.addEventListener(MT5_SETTINGS_CHANGED_EVENT, refresh)
    window.addEventListener(VANTAGE_SETTINGS_CHANGED_EVENT, refresh)
    return () => {
      window.removeEventListener(MT5_SETTINGS_CHANGED_EVENT, refresh)
      window.removeEventListener(VANTAGE_SETTINGS_CHANGED_EVENT, refresh)
    }
  }, [])

  /** Нет/битый ticker в query → пишем актуальный (replace). */
  useEffect(() => {
    const raw = searchParams.get(TICKER_QUERY)?.trim() ?? ''
    if (raw === selected.ticker) {
      return
    }
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.set(TICKER_QUERY, selected.ticker)
        return next
      },
      { replace: true },
    )
  }, [searchParams, selected.ticker, setSearchParams])

  /** Deep-link: включаем плашку источника выбранной пары (Moex остаётся). */
  useEffect(() => {
    const needed = resolveArbFilterId(selected)
    setFilters((prev) => {
      if (prev.has(needed)) {
        return prev
      }
      const next = new Set(prev)
      next.add(needed)
      for (const locked of ARB_ALWAYS_ON_FILTERS) {
        next.add(locked)
      }
      return next
    })
  }, [selected.id])

  const onSelect = useCallback(
    (pair: ArbPair) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          next.set(TICKER_QUERY, pair.ticker)
          return next
        },
        { replace: true },
      )
    },
    [setSearchParams],
  )

  const onFiltersChange = useCallback(
    (nextFilters: Set<ArbFilterId>) => {
      for (const locked of ARB_ALWAYS_ON_FILTERS) {
        nextFilters.add(locked)
      }
      setFilters(new Set(nextFilters))
      const pairs = getArbPairsByFilters(nextFilters, forexAvailability)
      const stillVisible = pairs.some((pair) => pair.ticker === selected.ticker)
      if (!stillVisible && pairs[0]) {
        onSelect(pairs[0])
      }
    },
    [onSelect, selected.ticker, forexAvailability],
  )

  const onSelectFromTable = useCallback(
    (pair: ArbPair) => {
      onSelect(pair)
      if (isMobile) {
        setMobileTab('chart')
      }
    },
    [isMobile, onSelect],
  )

  if (isMobile) {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {mobileTab === 'chart' ? (
            <div className="min-h-0 min-w-0 flex-1">
              <AlorChart symbol={selected.ticker} height="100%" showWidgetBar={false} />
            </div>
          ) : null}
          {mobileTab === 'table' ? (
            <ArbitragesList
              pairs={visiblePairs}
              selectedTicker={selected.ticker}
              onSelect={onSelectFromTable}
              filters={filters}
              onFiltersChange={onFiltersChange}
              showFxproFilter={forexAvailability.fxpro}
              showAlfafxFilter={forexAvailability.alfafx}
              showBcsfxFilter={forexAvailability.bcsfx}
              showVantageFilter={forexAvailability.vantage}
              showGerchikFilter={forexAvailability.gerchik}
              quotes={quotes}
              showDetails={false}
              className="w-full flex-1"
            />
          ) : null}
          {mobileTab === 'positions' ? (
            <ArbPositionsPanel
              selectedTicker={selected.ticker}
              quotes={quotes}
              onSelectTicker={(ticker) => {
                const pair = allPairs.find((item) => item.ticker === ticker)
                if (pair) {
                  onSelect(pair)
                  setMobileTab('chart')
                }
              }}
              className="min-h-0 flex-1 overflow-hidden"
            />
          ) : null}
          {mobileTab === 'calculator' ? (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <ArbSpreadDetailsCard
                pair={selected}
                currentSpread={quotes[selected.ticker]?.last ?? null}
                className="border-t-0"
              />
            </div>
          ) : null}
        </div>
        <MobileBottomNav>
          <MobileBottomNavItem
            active={mobileTab === 'chart'}
            icon={<LineChart className="h-5 w-5 shrink-0" />}
            label="График"
            onClick={() => setMobileTab('chart')}
          />
          <MobileBottomNavItem
            active={mobileTab === 'table'}
            icon={<ArrowLeftRight className="h-5 w-5 shrink-0" />}
            label="Спреды"
            onClick={() => setMobileTab('table')}
          />
          <MobileBottomNavItem
            active={mobileTab === 'positions'}
            icon={<Briefcase className="h-5 w-5 shrink-0" />}
            label="Позиции"
            onClick={() => setMobileTab('positions')}
          />
          <MobileBottomNavItem
            active={mobileTab === 'calculator'}
            icon={<Calculator className="h-5 w-5 shrink-0" />}
            label="Калькулятор"
            onClick={() => setMobileTab('calculator')}
          />
        </MobileBottomNav>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 gap-1">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-1 overflow-hidden">
        <div className="min-h-0 min-w-0 flex-1">
          <AlorChart symbol={selected.ticker} height="100%" showWidgetBar={false} />
        </div>
        <ArbPositionsPanel
          selectedTicker={selected.ticker}
          quotes={quotes}
          onSelectTicker={(ticker) => {
            const pair = allPairs.find((item) => item.ticker === ticker)
            if (pair) {
              onSelect(pair)
            }
          }}
          className="h-[220px] overflow-hidden rounded-none bg-card"
        />
      </div>
      <ArbitragesList
        pairs={visiblePairs}
        selectedTicker={selected.ticker}
        onSelect={onSelect}
        filters={filters}
        onFiltersChange={onFiltersChange}
        showFxproFilter={forexAvailability.fxpro}
        showAlfafxFilter={forexAvailability.alfafx}
        showBcsfxFilter={forexAvailability.bcsfx}
        showVantageFilter={forexAvailability.vantage}
        showGerchikFilter={forexAvailability.gerchik}
        quotes={quotes}
      />
    </div>
  )
}
