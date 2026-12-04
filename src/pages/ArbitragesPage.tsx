import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeftRight, Briefcase, Calculator, LineChart } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import {
  ARB_PAIRS,
  ARB_PAIRS_BY_LIST,
  DEFAULT_ARB_LIST,
  DEFAULT_ARB_PAIR,
  resolveArbListId,
  type ArbListId,
  type ArbPair,
} from '@/arbitrages/arb-pairs'
import { loadArbPositions } from '@/arbitrages/arb-positions'
import { useArbQuotes } from '@/arbitrages/useArbQuotes'
import { AlorChart } from '@/components/AlorChart'
import { ArbitragesList } from '@/components/ArbitragesList'
import { ArbPositionsPanel } from '@/components/ArbPositionsPanel'
import { ArbSpreadDetailsCard } from '@/components/ArbSpreadDetailsCard'
import { MobileBottomNav, MobileBottomNavItem } from '@/components/ui/mobile-bottom-nav'
import { useIsMobile } from '@/useIsMobile'

/** Query-параметр выбранного спреда. */
const TICKER_QUERY = 'ticker'

/** Вкладки мобильного меню арбитражей. */
type ArbMobileTab = 'chart' | 'table' | 'positions' | 'calculator'

/**
 * Пара по ticker/id из query; неизвестный → default.
 */
function resolvePairFromQuery(raw: string | null): ArbPair {
  const value = raw?.trim()
  if (!value) {
    return DEFAULT_ARB_PAIR
  }
  return ARB_PAIRS.find((pair) => pair.ticker === value || pair.id === value) ?? DEFAULT_ARB_PAIR
}

/**
 * Арбитражи: десктоп — график + список; мобилка — табы График / Спреды / Позиции / Калькулятор.
 * Выбранный спред — в query `?ticker=…` (HashRouter: `/#/arbitrages?ticker=…`).
 */
export function ArbitragesPage() {
  const isMobile = useIsMobile()
  const [mobileTab, setMobileTab] = useState<ArbMobileTab>('chart')
  const [listId, setListId] = useState<ArbListId>(DEFAULT_ARB_LIST)
  const [searchParams, setSearchParams] = useSearchParams()
  const selected = useMemo(
    () => resolvePairFromQuery(searchParams.get(TICKER_QUERY)),
    [searchParams],
  )
  const visiblePairs = ARB_PAIRS_BY_LIST[listId]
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
      const pair = ARB_PAIRS.find((item) => item.ticker === pos.ticker)
      if (pair) {
        byTicker.set(pair.ticker, pair)
      }
    }
    return [...byTicker.values()]
  }, [visiblePairs, selected])
  const quotes = useArbQuotes(quotePairs)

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

  /** Список подстраиваем под пару из URL (deep-link на акции). */
  useEffect(() => {
    setListId(resolveArbListId(selected))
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

  const onListChange = useCallback(
    (nextListId: ArbListId) => {
      setListId(nextListId)
      const pairs = ARB_PAIRS_BY_LIST[nextListId]
      const stillVisible = pairs.some((pair) => pair.ticker === selected.ticker)
      if (!stillVisible && pairs[0]) {
        onSelect(pairs[0])
      }
    },
    [onSelect, selected.ticker],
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
              listId={listId}
              onListChange={onListChange}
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
                const pair = ARB_PAIRS.find((item) => item.ticker === ticker)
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
            const pair = ARB_PAIRS.find((item) => item.ticker === ticker)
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
        listId={listId}
        onListChange={onListChange}
        quotes={quotes}
      />
    </div>
  )
}
