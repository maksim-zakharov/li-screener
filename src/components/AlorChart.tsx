import { useEffect, useRef, useState, type MouseEvent } from 'react'
import type {
  ChartingLibraryFeatureset,
  IBrokerTerminal,
  IChartingLibraryWidget,
  LanguageCode,
  PlusClickParams,
  ResolutionString,
  Timezone,
  TradingTerminalFeatureset,
  TradingTerminalWidgetOptions,
} from '@/assets/charting_library'
import { TradedGroupHorizontalAlignment, widget } from '@/assets/charting_library'
import { ALOR_TOKEN_CHANGED_EVENT, getAlorRefreshToken } from '@/api/alor-client'
import { AlorTokenSetupGuide } from '@/components/AlorTokenSetupGuide'
import { AlorDatafeed, alorChartSymbolNeedsAlorToken } from '@/chart/alor-datafeed'
import {
  ARB_READONLY_BROKER_CONFIG,
  createArbReadonlyBroker,
  type ArbReadonlyBroker,
} from '@/chart/arb-readonly-broker'
import {
  createPlusClickContextMenu,
  openTickerSettingsFromPlusClick,
} from '@/chart/chart-plus-ticker-settings'
import { createLocalChartSaveLoadAdapter } from '@/chart/chart-save-load-adapter'
import { useChartAlertLines } from '@/chart/use-chart-alert-lines'
import { useChartWeekendHighlight } from '@/chart/use-chart-weekend-highlight'
import { useChartFairSiOverlay } from '@/chart/use-chart-fair-si-overlay'
import { getArbSiTwapMarkTooltip } from '@/chart/arb-si-twap'
import { useChartSiTwapOverlay } from '@/chart/use-chart-si-twap-overlay'
import { CHARTING_LIBRARY_PATH } from '@/lib/charting-library-path'

/** Строка pinned-тултипа TWAP. */
interface AlorChartTwapTooltipLine {
  /** Ключ */
  key: string
  /** Заголовок TWAP */
  header: boolean
  /** Префикс ноги */
  prefix: string
  /** BUY / SELL */
  side: string
  /** Хвост строки */
  rest: string
  /** Цвет стороны */
  sideClass: string
}

/**
 * Разбирает текст тултипа TWAP на строки UI.
 */
function parseAlorChartTwapTooltipLines(text: string): AlorChartTwapTooltipLine[] {
  const out: AlorChartTwapTooltipLine[] = []
  const lines = text.split('\n')
  for (let index = 0; index < lines.length; index += 1) {
    const trimmed = lines[index]?.trim() ?? ''
    if (!trimmed) {
      continue
    }
    if (trimmed === 'TWAP') {
      out.push({
        key: `h-${index}`,
        header: true,
        prefix: '',
        side: '',
        rest: 'TWAP',
        sideClass: '',
      })
      continue
    }
    const sideMatch = /^(.*?· )?(BUY|SELL)(.*)$/.exec(trimmed)
    if (!sideMatch) {
      out.push({
        key: `l-${index}`,
        header: false,
        prefix: '',
        side: '',
        rest: trimmed,
        sideClass: '',
      })
      continue
    }
    out.push({
      key: `l-${index}`,
      header: false,
      prefix: sideMatch[1] ?? '',
      side: sideMatch[2] ?? '',
      rest: sideMatch[3] ?? '',
      sideClass: sideMatch[2] === 'BUY' ? 'text-emerald-400' : 'text-red-400',
    })
  }
  return out
}

interface AlorChartProps {
  /** Тикер MOEX */
  symbol?: string
  /** Стартовый ТФ TradingView */
  interval?: ResolutionString
  /** Высота контейнера */
  height?: number | string
  /** Локаль виджета */
  locale?: LanguageCode
  /** Показывать правую панель TV (watchlist / details). По умолчанию true. */
  showWidgetBar?: boolean
  /**
   * Отдельное хранилище layout/рисунков.
   * Пусто — общий график li-screener.
   */
  layoutNamespace?: string
  /** Грузить последний layout из хранилища. По умолчанию true. */
  loadLastChart?: boolean
  /**
   * Урезанный UI: без индикаторов, сетки, поиска, левого тулбара и нижней шкалы дат.
   */
  compactUi?: boolean
}

/**
 * Полный UI графика. Broker — только линии позиций (read-only),
 * торговый UI выключен.
 */
const DISABLED_FEATURES: TradingTerminalFeatureset[] = [
  'widget_logo' as ChartingLibraryFeatureset as TradingTerminalFeatureset,
  'trading_account_manager',
  'open_account_manager',
  'order_panel',
  'order_info',
  'buy_sell_buttons',
  'broker_button',
  'trading_notifications',
  'show_trading_notifications_history',
  'show_order_panel_on_start',
  'dom_widget',
]

const COMPACT_DISABLED_FEATURES: TradingTerminalFeatureset[] = [
  'header_indicators',
  'header_symbol_search',
  'symbol_search_hot_key',
  'header_quick_search',
  'left_toolbar',
  'timeframes_toolbar',
  'create_volume_indicator_by_default',
  'header_saveload',
  'header_fullscreen_button',
  'header_screenshot',
  'header_layouttoggle',
]

const COMPACT_GRID_OVERRIDES = {
  'paneProperties.gridLinesMode': 'both' as const,
}

const COMPACT_LEGEND_OVERRIDES = {
  'paneProperties.legendProperties.showSeriesTitle': false,
  'paneProperties.legendProperties.showSeriesOHLC': false,
  'paneProperties.legendProperties.showBarChange': false,
  'paneProperties.legendProperties.showLastDayChange': false,
  'paneProperties.legendProperties.showVolume': false,
}

const COMPACT_ENABLED_FEATURES: TradingTerminalFeatureset[] = [
  'disable_legend_inplace_symbol_change',
]

const ENABLED_FEATURES: TradingTerminalFeatureset[] = [
  'side_toolbar_in_fullscreen_mode',
  'header_in_fullscreen_mode',
  'chart_crosshair_menu',
  'seconds_resolution',
  'chart_template_storage',
  'use_localstorage_for_settings',
  'items_favoriting',
  'study_templates',
  'datasource_copypaste',
  /** Рисунки отдельно от layout — saveLineToolsAndGroups / loadLineToolsAndGroups */
  'saveload_separate_drawings_storage',
  'determine_first_data_request_size_using_visible_range' as TradingTerminalFeatureset,
  /** Symbol Search: сборка спредов A/B/*factor */
  'show_spread_operators',
  'allow_arbitrary_symbol_search_input',
  'hide_exponentiation_spread_operator',
  'hide_reciprocal_spread_operator',
]

/** Нормализация тикера для сравнения (без биржи, upper). */
function normalizeChartSymbol(value: string): string {
  return value
    .trim()
    .replace(/^MOEX:/i, '')
    .replace(/^SPBX:/i, '')
    .toUpperCase()
}

/**
 * Ставит тикер на activeChart с retry и защитой от устаревших ответов.
 */
async function applyChartSymbol(
  chartWidget: IChartingLibraryWidget,
  symbol: string,
  genRef: { current: number },
): Promise<void> {
  const next = symbol.trim()
  if (!next) {
    return
  }
  const gen = ++genRef.current

  for (let attempt = 0; attempt < 3; attempt++) {
    if (gen !== genRef.current) {
      return
    }
    try {
      const chartApi = chartWidget.activeChart()
      if (!chartApi) {
        await new Promise((resolve) => window.setTimeout(resolve, 50))
        continue
      }
      const current = normalizeChartSymbol(String(chartApi.symbol?.() ?? ''))
      if (current === normalizeChartSymbol(next)) {
        return
      }
      const ok = await Promise.resolve(chartApi.setSymbol(next))
      if (gen !== genRef.current) {
        return
      }
      const after = normalizeChartSymbol(String(chartApi.symbol?.() ?? ''))
      if (ok !== false || after === normalizeChartSymbol(next)) {
        try {
          chartApi.reloadLineToolsFromServer?.()
        } catch {
          // ignore
        }
        return
      }
      await new Promise((resolve) => window.setTimeout(resolve, 80))
    } catch (err) {
      if (gen !== genRef.current) {
        return
      }
      console.warn('AlorChart setSymbol:', err)
      await new Promise((resolve) => window.setTimeout(resolve, 80))
    }
  }
}

/**
 * TradingView-график Alor (MOEX) с полным UI.
 * Виджет создаётся один раз; смена тикера — `setSymbol` без remount (как TradeFi).
 * Пересоздание — только при смене токена.
 */
export function AlorChart({
  symbol = 'SBER',
  interval = '15' as ResolutionString,
  height = 520,
  locale = 'ru',
  showWidgetBar = true,
  layoutNamespace,
  loadLastChart = true,
  compactUi = false,
}: AlorChartProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const widgetRef = useRef<IChartingLibraryWidget | null>(null)
  const brokerRef = useRef<ArbReadonlyBroker | null>(null)
  const propsRef = useRef({
    symbol,
    interval,
    locale,
    showWidgetBar,
    layoutNamespace,
    loadLastChart,
    compactUi,
  })
  propsRef.current = {
    symbol,
    interval,
    locale,
    showWidgetBar,
    layoutNamespace,
    loadLastChart,
    compactUi,
  }
  /** Поколение setSymbol — отсекает устаревшие async-ответы (ready / load_last_chart / клик). */
  const setSymbolGenRef = useRef(0)
  const [tokenMissing, setTokenMissing] = useState(
    () => alorChartSymbolNeedsAlorToken(symbol) && !getAlorRefreshToken(),
  )
  const [error, setError] = useState<string | null>(null)
  /** Инкремент только при ALOR_TOKEN_CHANGED — единственный повод пересоздать виджет. */
  const [chartEpoch, setChartEpoch] = useState(0)
  /** Бамп после chartReady — чтобы setSymbol сработал, когда iframe уже есть. */
  const [chartReadyVersion, setChartReadyVersion] = useState(0)
  const pointerRef = useRef({ x: 0, y: 0 })
  const [twapTooltip, setTwapTooltip] = useState<{
    id: string
    text: string
    x: number
    y: number
  } | null>(null)

  useEffect(() => {
    const onTokenChanged = () => {
      setTokenMissing(alorChartSymbolNeedsAlorToken(propsRef.current.symbol) && !getAlorRefreshToken())
      setChartEpoch((epoch) => epoch + 1)
    }
    window.addEventListener(ALOR_TOKEN_CHANGED_EVENT, onTokenChanged)
    return () => window.removeEventListener(ALOR_TOKEN_CHANGED_EVENT, onTokenChanged)
  }, [])

  useEffect(() => {
    const container = containerRef.current
    if (!container) {
      return
    }

    const {
      symbol: currentSymbol,
      interval: currentInterval,
      locale: currentLocale,
      showWidgetBar: widgetBarOn,
      layoutNamespace: currentNamespace,
      loadLastChart: shouldLoadLastChart,
      compactUi: compact,
    } = propsRef.current

    if (alorChartSymbolNeedsAlorToken(currentSymbol) && !getAlorRefreshToken()) {
      setTokenMissing(true)
      return
    }

    setTokenMissing(false)
    setError(null)
    setChartReadyVersion(0)

    if (!currentSymbol.trim()) {
      return
    }

    const datafeed = new AlorDatafeed()
    const disabledFeatures: TradingTerminalFeatureset[] = [...DISABLED_FEATURES]
    if (!widgetBarOn) {
      disabledFeatures.push(
        'right_toolbar',
        'show_right_widgets_panel_by_default',
      )
    }
    if (compact) {
      disabledFeatures.push(...COMPACT_DISABLED_FEATURES)
    }
    const enabledFeatures: TradingTerminalFeatureset[] = compact
      ? ENABLED_FEATURES.filter((feature) => feature !== 'use_localstorage_for_settings')
      : [...ENABLED_FEATURES]
    if (compact) {
      enabledFeatures.push(...COMPACT_ENABLED_FEATURES)
    }

    const config: TradingTerminalWidgetOptions = {
      debug: false,
      container,
      symbol: currentSymbol.trim(),
      interval: currentInterval,
      locale: currentLocale,
      library_path: CHARTING_LIBRARY_PATH,
      datafeed,
      fullscreen: false,
      autosize: true,
      timezone: 'Europe/Moscow' as Timezone,
      theme: 'dark',
      overrides: {
        'paneProperties.background': 'rgb(16,16,20)',
        'paneProperties.backgroundType': 'solid',
        'tradingProperties.showPositions': true,
        'tradingProperties.showOrders': true,
        'tradingProperties.positionPL.visibility': true,
        'tradingProperties.bracketsPL.visibility': true,
        'tradingProperties.extendLeft': true,
        'tradingProperties.lineLength': 50,
        /** PnL/qty бейдж по центру линии, не справа. */
        'tradingProperties.horizontalAlignment': TradedGroupHorizontalAlignment.Center,
        'tradingProperties.showReverse': false,
        ...(compact ? { ...COMPACT_GRID_OVERRIDES, ...COMPACT_LEGEND_OVERRIDES } : {}),
      },
      loading_screen: {
        backgroundColor: 'rgb(16,16,20)',
        foregroundColor: 'rgb(173,177,184)',
      },
      disabled_features: disabledFeatures,
      enabled_features: enabledFeatures,
      custom_css_url: `${CHARTING_LIBRARY_PATH}tw-chart-theme.css`,
      auto_save_delay: 1,
      client_id: currentNamespace?.trim() ? `li-screener-${currentNamespace.trim()}` : 'li-screener',
      user_id: 'local',
      load_last_chart: shouldLoadLastChart,
      save_load_adapter: createLocalChartSaveLoadAdapter(currentNamespace),
      /** Plus: без меню линии / лимитки / стопа — только наш диалог в onPlusClick. */
      context_menu: createPlusClickContextMenu(),
      widgetbar: {
        details: widgetBarOn,
        watchlist: widgetBarOn,
        news: false,
        datawindow: widgetBarOn,
      },
      broker_config: ARB_READONLY_BROKER_CONFIG,
      broker_factory: (host): IBrokerTerminal => {
        const broker = createArbReadonlyBroker(host)
        brokerRef.current = broker
        return broker
      },
    }

    let chartWidget: IChartingLibraryWidget
    try {
      chartWidget = new widget(config)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      return
    }

    widgetRef.current = chartWidget

    const handlePlusClick = (params: PlusClickParams) => {
      if (widgetRef.current !== chartWidget) {
        return
      }
      openTickerSettingsFromPlusClick(params, propsRef.current.symbol, chartWidget)
    }

    void chartWidget.chartReady().then(() => {
      if (widgetRef.current !== chartWidget) {
        return
      }
      try {
        chartWidget.applyOverrides({
          'tradingProperties.horizontalAlignment': TradedGroupHorizontalAlignment.Center,
          'tradingProperties.lineLength': 50,
          'tradingProperties.extendLeft': true,
          'tradingProperties.positionPL.visibility': true,
          'tradingProperties.bracketsPL.visibility': true,
          'tradingProperties.showOrders': true,
          'tradingProperties.showReverse': false,
          ...(compact ? { ...COMPACT_GRID_OVERRIDES, ...COMPACT_LEGEND_OVERRIDES } : {}),
        })
      } catch {
        // ignore
      }
      try {
        chartWidget.activeChart().getTimezoneApi().setTimezone('Europe/Moscow')
      } catch {
        // ignore
      }
      if (compact) {
        const clearStudies = () => {
          if (widgetRef.current !== chartWidget) {
            return
          }
          try {
            chartWidget.activeChart().removeAllStudies()
          } catch {
            // ignore
          }
        }
        clearStudies()
        window.setTimeout(clearStudies, 300)
        const restoreGrid = () => {
          if (widgetRef.current !== chartWidget) {
            return
          }
          try {
            chartWidget.applyOverrides({ ...COMPACT_GRID_OVERRIDES, ...COMPACT_LEGEND_OVERRIDES })
          } catch {
            // ignore
          }
        }
        restoreGrid()
        window.setTimeout(restoreGrid, 300)
        window.setTimeout(restoreGrid, 1000)
      }
      try {
        chartWidget.subscribe('onAutoSaveNeeded', () => {
          if (widgetRef.current !== chartWidget) {
            return
          }
          void chartWidget
            .saveChartToServer({
              defaultChartName: currentNamespace?.trim() ? `li-screener-${currentNamespace.trim()}` : 'li-screener',
            })
            .catch((err) => {
              console.warn('AlorChart auto-save:', err)
            })
        })
      } catch {
        // ignore
      }
      try {
        chartWidget.subscribe('onPlusClick', handlePlusClick)
      } catch (err) {
        console.warn('AlorChart onPlusClick:', err)
      }
      try {
        chartWidget.subscribe('mouse_down', (params) => {
          const rect = containerRef.current?.getBoundingClientRect()
          pointerRef.current = {
            x: params.clientX - (rect?.left ?? 0),
            y: params.clientY - (rect?.top ?? 0),
          }
        })
      } catch (err) {
        console.warn('AlorChart mouse_down:', err)
      }
      try {
        chartWidget.subscribe('onMarkClick', (markId) => {
          if (widgetRef.current !== chartWidget) {
            return
          }
          const tip = getArbSiTwapMarkTooltip(markId)
          if (!tip) {
            setTwapTooltip(null)
            return
          }
          const id = String(markId)
          setTwapTooltip((prev) =>
            prev?.id === id
              ? null
              : {
                  id,
                  text: tip,
                  x: pointerRef.current.x,
                  y: pointerRef.current.y,
                },
          )
        })
      } catch (err) {
        console.warn('AlorChart onMarkClick:', err)
      }
      setChartReadyVersion((v) => v + 1)
      /**
       * load_last_chart подменяет тикер после ready — ещё раз жёстко ставим props.
       * Поколение отсечёт ответ, если пользователь уже кликнул другой тикер.
       */
      window.setTimeout(() => {
        if (widgetRef.current !== chartWidget) {
          return
        }
        void applyChartSymbol(chartWidget, propsRef.current.symbol, setSymbolGenRef)
      }, 100)
    })

    return () => {
      setSymbolGenRef.current += 1
      try {
        chartWidget.unsubscribe('onPlusClick', handlePlusClick)
      } catch {
        // ignore
      }
      setTwapTooltip(null)
      try {
        brokerRef.current?.destroy()
      } catch {
        // ignore
      }
      brokerRef.current = null
      try {
        chartWidget.remove()
      } catch {
        // already removed
      }
      if (widgetRef.current === chartWidget) {
        widgetRef.current = null
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- symbol меняется через setSymbol
  }, [chartEpoch, layoutNamespace, loadLastChart, compactUi])

  /**
   * Смена тикера без remount — как TradeFi: activeChart().setSymbol.
   */
  useEffect(() => {
    const chartWidget = widgetRef.current
    const next = symbol.trim()
    if (!next || !chartWidget || chartReadyVersion <= 0) {
      return
    }
    void applyChartSymbol(chartWidget, next, setSymbolGenRef)
  }, [symbol, chartReadyVersion])

  useChartAlertLines(widgetRef, symbol, chartReadyVersion)
  useChartWeekendHighlight(widgetRef, symbol, chartReadyVersion)
  useChartFairSiOverlay(widgetRef, chartReadyVersion, symbol)
  const siTwap = useChartSiTwapOverlay(widgetRef, chartReadyVersion, symbol)

  const sizeStyle = typeof height === 'number' ? { height } : { height }
  const twapStatusText = siTwap.status
  const twapLines = twapTooltip ? parseAlorChartTwapTooltipLines(twapTooltip.text) : []
  const twapTooltipStyle = twapTooltip
    ? { left: twapTooltip.x + 12, top: twapTooltip.y + 12 }
    : undefined

  const handleChartMouseMove = (event: MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    pointerRef.current = {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    }
  }

  const handleChartMouseDown = () => {
    setTwapTooltip(null)
  }

  return (
    <div
      className="relative size-full min-h-0 overflow-hidden bg-tmp-17181e"
      style={sizeStyle}
      onMouseMove={handleChartMouseMove}
      onMouseDown={handleChartMouseDown}
    >
      {tokenMissing ? (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-tmp-17181e px-4">
          <div className="w-full max-w-md rounded-md border border-[rgba(166,189,213,0.2)] bg-[rgb(19,19,23)] px-4 py-4 shadow-lg">
            <div className="mb-1 text-sm font-semibold text-foreground">Нужен Alor refresh token</div>
            <p className="mb-3 text-xs text-muted-foreground">
              Откройте «Настройки» в шапке и вставьте API-ключ. Как получить:
            </p>
            <AlorTokenSetupGuide />
          </div>
        </div>
      ) : null}
      {error ? (
        <div className="absolute inset-x-0 top-0 z-10 bg-destructive/20 px-3 py-2 text-sm text-destructive">
          {error}
        </div>
      ) : null}
      {twapStatusText ? (
        <div className="pointer-events-none absolute left-2 top-2 z-10 rounded bg-black/55 px-2 py-1 text-[11px] text-muted-foreground">
          {twapStatusText}
        </div>
      ) : null}
      {twapTooltip ? (
        <div
          className="pointer-events-auto absolute z-20 max-w-xs rounded-md border border-[rgba(166,189,213,0.25)] bg-[rgb(19,19,23)] px-2.5 py-2 text-xs shadow-lg"
          style={twapTooltipStyle}
          role="status"
          onMouseDown={(event) => event.stopPropagation()}
        >
          {twapLines.map((line) =>
            line.header ? (
              <div key={line.key} className="mb-0.5 font-semibold text-foreground">
                {line.rest}
              </div>
            ) : line.side ? (
              <div key={line.key}>
                {line.prefix ? <span className="text-muted-foreground">{line.prefix}</span> : null}
                <span className={`font-semibold ${line.sideClass}`}>{line.side}</span>
                <span className="text-muted-foreground">{line.rest}</span>
              </div>
            ) : (
              <div key={line.key} className="text-muted-foreground">
                {line.rest}
              </div>
            ),
          )}
        </div>
      ) : null}
      <div ref={containerRef} className="size-full min-h-0" />
    </div>
  )
}
