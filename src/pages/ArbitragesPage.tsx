import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeftRight, Briefcase, Calculator, LineChart } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import {
  DEFAULT_ARB_PAIR,
  getArbPairs,
  getArbPairsBySelection,
  resolveArbCategoryId,
  resolveArbSourceId,
  resolveArbSpreadTypeId,
  tickerToCustomArbPair,
  type ArbCategoryId,
  type ArbForexAvailability,
  type ArbPair,
  type ArbSourceId,
  type ArbSpreadTypeId,
} from '@/arbitrages/arb-pairs'
import {
  addArbListCustom,
  loadArbListCustom,
  removeArbListCustom,
  saveArbListCustom,
} from '@/arbitrages/arb-list-custom-storage'
import {
  loadArbListSelection,
  saveArbListSelection,
} from '@/arbitrages/arb-list-selection-storage'
import { loadArbPositions } from '@/arbitrages/arb-positions'
import { useArbQuotes } from '@/arbitrages/useArbQuotes'
import {
  hasMetatraderBrokerSession,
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

/** Доступность forex-брокеров: FXPRO в Tauri; Alfa/BCS/Gerchik — по MT5-сессиям. */
function resolveForexAvailability(): ArbForexAvailability {
  return {
    fxpro: isTauriShell(),
    alfafx: hasMetatraderBrokerSession('alfaforex'),
    bcsfx: hasMetatraderBrokerSession('bcsforex'),
    vantage: isTauriShell() && hasVantageSession(),
    gerchik: hasMetatraderBrokerSession('gerchik'),
    bybitfx: isTauriShell(),
  }
}

/**
 * Мержит builtin и кастомные пары; при совпадении ticker побеждает custom.
 */
function mergeArbPairs(
  builtin: readonly ArbPair[],
  custom: readonly ArbPair[],
): ArbPair[] {
  const byTicker = new Map<string, ArbPair>()
  for (const pair of builtin) {
    byTicker.set(pair.ticker, pair)
  }
  for (const pair of custom) {
    byTicker.set(pair.ticker, pair)
  }
  return [...byTicker.values()]
}

/**
 * Пара по ticker/id из query; неизвестный → default.
 */
function resolvePairFromQuery(
  raw: string | null,
  availability: ArbForexAvailability,
  customPairs: readonly ArbPair[],
): ArbPair {
  const value = raw?.trim()
  if (!value) {
    return DEFAULT_ARB_PAIR
  }
  const customHit = customPairs.find((pair) => pair.ticker === value || pair.id === value)
  if (customHit) {
    return customHit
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
  const [customTickers, setCustomTickers] = useState<string[]>(() => loadArbListCustom())
  const customPairs = useMemo(() => {
    const out: ArbPair[] = []
    for (const ticker of customTickers) {
      const pair = tickerToCustomArbPair(ticker)
      if (pair) {
        out.push(pair)
      }
    }
    return out
  }, [customTickers])
  const customTickerSet = useMemo(() => new Set(customTickers), [customTickers])
  const allPairs = useMemo(
    () => mergeArbPairs(getArbPairs(forexAvailability), customPairs),
    [forexAvailability, customPairs],
  )
  const [mobileTab, setMobileTab] = useState<ArbMobileTab>('chart')
  const [sources, setSources] = useState<Set<ArbSourceId>>(() => loadArbListSelection().sources)
  const [categories, setCategories] = useState<Set<ArbCategoryId>>(
    () => loadArbListSelection().categories,
  )
  const [spreadTypes, setSpreadTypes] = useState<Set<ArbSpreadTypeId>>(
    () => loadArbListSelection().spreadTypes,
  )
  const [searchParams, setSearchParams] = useSearchParams()
  const selected = useMemo(
    () => resolvePairFromQuery(searchParams.get(TICKER_QUERY), forexAvailability, customPairs),
    [searchParams, forexAvailability, customPairs],
  )
  const visiblePairs = useMemo(
    () =>
      mergeArbPairs(
        getArbPairsBySelection(sources, categories, forexAvailability, spreadTypes),
        customPairs,
      ),
    [sources, categories, forexAvailability, spreadTypes, customPairs],
  )
  /**
   * Quotes только для открытого списка (+ выбранный спред и тикеры позиций).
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

  /** Обновить доступность брокеров после логина/логаута MT5 / Vantage. */
  useEffect(() => {
    const refresh = () => setForexAvailability(resolveForexAvailability())
    window.addEventListener(MT5_SETTINGS_CHANGED_EVENT, refresh)
    window.addEventListener(VANTAGE_SETTINGS_CHANGED_EVENT, refresh)
    return () => {
      window.removeEventListener(MT5_SETTINGS_CHANGED_EVENT, refresh)
      window.removeEventListener(VANTAGE_SETTINGS_CHANGED_EVENT, refresh)
    }
  }, [])

  /** Persist источников / категорий / типов спреда. */
  useEffect(() => {
    saveArbListSelection({ sources, categories, spreadTypes })
  }, [sources, categories, spreadTypes])

  /** Persist кастомных спредов. */
  useEffect(() => {
    saveArbListCustom(customTickers)
  }, [customTickers])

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

  /** Deep-link: включаем источник, категорию и тип спреда выбранной пары. */
  useEffect(() => {
    const neededSource = resolveArbSourceId(selected)
    const neededCategory = resolveArbCategoryId(selected)
    const neededSpreadType = resolveArbSpreadTypeId(selected)
    setSources((prev) => {
      if (prev.has(neededSource)) {
        return prev
      }
      const next = new Set(prev)
      next.add(neededSource)
      return next
    })
    setCategories((prev) => {
      if (prev.has(neededCategory)) {
        return prev
      }
      const next = new Set(prev)
      next.add(neededCategory)
      return next
    })
    setSpreadTypes((prev) => {
      if (prev.has(neededSpreadType)) {
        return prev
      }
      const next = new Set(prev)
      next.add(neededSpreadType)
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

  const ensureSelectionVisible = useCallback(
    (
      nextSources: Set<ArbSourceId>,
      nextCategories: Set<ArbCategoryId>,
      nextSpreadTypes: Set<ArbSpreadTypeId>,
    ) => {
      if (customTickerSet.has(selected.ticker)) {
        return
      }
      const pairs = getArbPairsBySelection(
        nextSources,
        nextCategories,
        forexAvailability,
        nextSpreadTypes,
      )
      const stillVisible = pairs.some((pair) => pair.ticker === selected.ticker)
      if (!stillVisible && pairs[0]) {
        onSelect(pairs[0])
      }
    },
    [customTickerSet, forexAvailability, onSelect, selected.ticker],
  )

  const onAddCustom = useCallback(
    (ticker: string): string | null => {
      const pair = tickerToCustomArbPair(ticker)
      if (!pair) {
        return 'Нужны минимум две ноги через /'
      }
      if (customTickerSet.has(pair.ticker)) {
        return 'Такой спред уже добавлен'
      }
      setCustomTickers((prev) => addArbListCustom(prev, pair.ticker))
      onSelect(pair)
      return null
    },
    [customTickerSet, onSelect],
  )

  const onRemoveCustom = useCallback(
    (ticker: string) => {
      setCustomTickers((prev) => removeArbListCustom(prev, ticker))
      if (selected.ticker === ticker) {
        const nextVisible = mergeArbPairs(
          getArbPairsBySelection(sources, categories, forexAvailability, spreadTypes),
          customPairs.filter((pair) => pair.ticker !== ticker),
        )
        onSelect(nextVisible[0] ?? DEFAULT_ARB_PAIR)
      }
    },
    [
      categories,
      customPairs,
      forexAvailability,
      onSelect,
      selected.ticker,
      sources,
      spreadTypes,
    ],
  )

  const onSourcesChange = useCallback(
    (nextSources: Set<ArbSourceId>) => {
      setSources(new Set(nextSources))
      ensureSelectionVisible(nextSources, categories, spreadTypes)
    },
    [categories, spreadTypes, ensureSelectionVisible],
  )

  const onCategoriesChange = useCallback(
    (nextCategories: Set<ArbCategoryId>) => {
      setCategories(new Set(nextCategories))
      ensureSelectionVisible(sources, nextCategories, spreadTypes)
    },
    [sources, spreadTypes, ensureSelectionVisible],
  )

  const onSpreadTypesChange = useCallback(
    (nextSpreadTypes: Set<ArbSpreadTypeId>) => {
      setSpreadTypes(new Set(nextSpreadTypes))
      ensureSelectionVisible(sources, categories, nextSpreadTypes)
    },
    [sources, categories, ensureSelectionVisible],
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

  const listProps = {
    pairs: visiblePairs,
    selectedTicker: selected.ticker,
    sources,
    categories,
    spreadTypes,
    onSourcesChange,
    onCategoriesChange,
    onSpreadTypesChange,
    availability: forexAvailability,
    quotes,
    customTickers: customTickerSet,
    onAddCustom,
    onRemoveCustom,
  }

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
              {...listProps}
              onSelect={onSelectFromTable}
              showDetails={false}
              className="w-full flex-1"
            />
          ) : null}
          {mobileTab === 'positions' ? (
            <ArbPositionsPanel
              selectedTicker={selected.ticker}
              pairs={allPairs}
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
          pairs={allPairs}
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
      <ArbitragesList {...listProps} onSelect={onSelect} />
    </div>
  )
}
