import { useEffect, useRef, useState } from 'react'
import type {
  ChartingLibraryFeatureset,
  EntityId,
  IChartingLibraryWidget,
  LanguageCode,
  PlusClickParams,
  ResolutionString,
  Timezone,
  TradingTerminalFeatureset,
  TradingTerminalWidgetOptions,
} from '@/assets/charting_library'
import { ChartStyle, widget } from '@/assets/charting_library'
import { ALOR_TOKEN_CHANGED_EVENT, getAlorRefreshToken } from '@/api/alor-client'
import { getOiServiceToken } from '@/api/oi-service'
import { AlorTokenSetupGuide } from '@/components/AlorTokenSetupGuide'
import {
  createPlusClickContextMenu,
  openTickerSettingsFromPlusClick,
} from '@/chart/chart-plus-ticker-settings'
import { createLocalChartSaveLoadAdapter } from '@/chart/chart-save-load-adapter'
import { loadOiDrawingsForSymbol, saveOiDrawingsForSymbol } from '@/chart/oi-drawings-storage'
import { OiAlorDatafeed } from '@/chart/oi-alor-datafeed'
import {
  formatOiChartSymbol,
  OI_COMPARE_SERIES,
  OI_VOLUME_DOWN_COLOR,
  OI_VOLUME_UP_COLOR,
  oiCompareSymbolsForTicker,
  parseOiMetric,
} from '@/chart/oi-symbols'
import { useChartAlertLines } from '@/chart/use-chart-alert-lines'
import { CHARTING_LIBRARY_PATH } from '@/lib/charting-library-path'

interface OiChartProps {
  /** Базовый тикер MOEX/Alor (свечи). */
  symbol: string
  /** Стартовый ТФ TradingView. */
  interval?: ResolutionString
  /** Высота контейнера. */
  height?: number | string
  /** Локаль виджета. */
  locale?: LanguageCode
}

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
  'right_toolbar',
  'show_right_widgets_panel_by_default',
]

const ENABLED_FEATURES: TradingTerminalFeatureset[] = [
  'side_toolbar_in_fullscreen_mode',
  'header_in_fullscreen_mode',
  'chart_crosshair_menu',
  'seconds_resolution',
  'study_templates',
  'datasource_copypaste',
  /** Рисуки отдельно от layout — saveLineToolsAndGroups / loadLineToolsAndGroups */
  'saveload_separate_drawings_storage',
  'determine_first_data_request_size_using_visible_range' as TradingTerminalFeatureset,
]

/** localStorage: последний ТФ страницы ОИ. */
const OI_INTERVAL_STORAGE_KEY = 'li-screener.oi.chart-interval'

/** Читает сохранённый ТФ; иначе fallback. */
function readSavedOiInterval(fallback: ResolutionString): ResolutionString {
  try {
    const raw = localStorage.getItem(OI_INTERVAL_STORAGE_KEY)?.trim()
    if (raw) {
      return raw as ResolutionString
    }
  } catch {
    // ignore
  }
  return fallback
}

/** Пишет выбранный ТФ. */
function writeSavedOiInterval(interval: string): void {
  const trimmed = interval.trim()
  if (!trimmed) {
    return
  }
  try {
    localStorage.setItem(OI_INTERVAL_STORAGE_KEY, trimmed)
  } catch {
    // ignore
  }
}

/** Нормализация тикера для сравнения. */
function normalizeChartSymbol(value: string): string {
  return value
    .trim()
    .replace(/^MOEX:/i, '')
    .replace(/^SPBX:/i, '')
    .toUpperCase()
}

/** Снимок рисунков с графика → localStorage (по тикеру). */
function persistOiChartDrawings(chartWidget: IChartingLibraryWidget, symbolHint?: string): void {
  try {
    const chartApi = chartWidget.activeChart()
    if (!chartApi?.getLineToolsState) {
      return
    }
    const symbol = symbolHint?.trim() || String(chartApi.symbol?.() ?? '')
    if (!symbol.trim()) {
      return
    }
    saveOiDrawingsForSymbol(symbol, chartApi.getLineToolsState())
  } catch (error) {
    console.warn('OiChart persist drawings:', error)
  }
}

/** Восстанавливает рисунки тикера на график. */
async function restoreOiChartDrawings(
  chartWidget: IChartingLibraryWidget,
  symbol: string,
): Promise<void> {
  const state = loadOiDrawingsForSymbol(symbol)
  if (!state) {
    return
  }
  try {
    const chartApi = chartWidget.activeChart()
    if (!chartApi?.applyLineToolsState) {
      return
    }
    await chartApi.applyLineToolsState(state)
  } catch (error) {
    console.warn('OiChart restore drawings:', error)
  }
}

type OiChartApi = NonNullable<ReturnType<IChartingLibraryWidget['activeChart']>>

/** Собирает id всех OI Overlay на графике. */
function collectOiStudyIds(chartApi: OiChartApi, extra: readonly EntityId[] = []): EntityId[] {
  const ids = new Set<EntityId>(extra)
  try {
    for (const info of chartApi.getAllStudies()) {
      if (parseOiMetric(info.name)) {
        ids.add(info.id)
        continue
      }
      const studyName = info.name.trim().toLowerCase()
      if (studyName !== 'overlay' && studyName !== 'compare') {
        continue
      }
      try {
        const inputs = chartApi.getStudyById(info.id).getInputValues()
        const symbolValue = inputs.find((item) => item.id === 'symbol')?.value
        if (parseOiMetric(String(symbolValue ?? ''))) {
          ids.add(info.id)
        }
      } catch {
        // не трогаем чужой Overlay
      }
    }
  } catch {
    // ignore
  }
  return [...ids]
}

/**
 * Схлопывает панели без основной серии — иначе после removeEntity
 * новый Overlay садится в пустую панель, unmergeDown не работает, «Физ Long» пропадает.
 */
function collapseNonMainPanes(chartApi: OiChartApi): void {
  try {
    const panes = chartApi.getPanes()
    for (let i = panes.length - 1; i >= 0; i -= 1) {
      const pane = panes[i]
      if (!pane || pane.hasMainSeries()) {
        continue
      }
      try {
        pane.collapse()
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
}

/**
 * Снимает все OI Overlay: по сохранённым id и sweep getAllStudies
 * (иначе при смене тикера старые панели остаются).
 */
function removeOiCompareStudies(
  chartApi: ReturnType<IChartingLibraryWidget['activeChart']>,
  studyIdsRef: { current: EntityId[] },
): void {
  if (!chartApi) {
    studyIdsRef.current = []
    return
  }
  for (const id of collectOiStudyIds(chartApi, studyIdsRef.current)) {
    try {
      chartApi.removeEntity(id)
    } catch {
      // уже снято
    }
  }
  studyIdsRef.current = []
  collapseNonMainPanes(chartApi)
}

/**
 * Overlay — price study: сначала на main с ценой, потом unmergeDown на свою панель.
 */
function moveOverlayToOwnPane(chartApi: OiChartApi, id: EntityId): void {
  try {
    const study = chartApi.getStudyById(id)
    // Если TV положил Overlay в пустую панель — подтянуть к main, иначе unmergeDown no-op.
    for (let step = 0; step < 8; step += 1) {
      const pane = chartApi.getPanes()[study.paneIndex()]
      if (!pane || pane.hasMainSeries()) {
        break
      }
      try {
        study.mergeUp()
      } catch {
        break
      }
    }
    study.unmergeDown()
  } catch {
    // остаётся на текущей панели
  }
}

/**
 * Ставит основной тикер (если сменился) и один раз вешает Overlay ОИ.
 */
async function applyOiSymbolAndStudies(
  chartWidget: IChartingLibraryWidget,
  symbol: string,
  genRef: { current: number },
  studyIdsRef: { current: EntityId[] },
  syncedTickerRef: { current: string },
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
      const want = normalizeChartSymbol(next)
      const symbolChanged = current !== want

      if (symbolChanged) {
        // Сначала снять панели — иначе id теряются, а Overlay остаются.
        removeOiCompareStudies(chartApi, studyIdsRef)
        syncedTickerRef.current = ''
        const ok = await Promise.resolve(chartApi.setSymbol(next))
        if (gen !== genRef.current) {
          return
        }
        const after = normalizeChartSymbol(String(chartApi.symbol?.() ?? ''))
        if (ok === false && after !== want) {
          await new Promise((resolve) => window.setTimeout(resolve, 80))
          continue
        }
        await restoreOiChartDrawings(chartWidget, next)
      }

      if (
        normalizeChartSymbol(syncedTickerRef.current) === want &&
        studyIdsRef.current.length === OI_COMPARE_SERIES.length &&
        collectOiStudyIds(chartApi).length === OI_COMPARE_SERIES.length
      ) {
        return
      }

      await syncOiCompareStudies(chartWidget, next, genRef, studyIdsRef, syncedTickerRef)
      // После Overlay — ещё раз подтянуть рисунки (createStudy мог сбросить shapes).
      await restoreOiChartDrawings(chartWidget, next)
      return
    } catch (err) {
      if (gen !== genRef.current) {
        return
      }
      console.warn('OiChart setSymbol/studies:', err)
      await new Promise((resolve) => window.setTimeout(resolve, 80))
    }
  }
}

/**
 * Снимает прошлые OI Overlay и вешает серии ОИ на отдельные панели.
 */
async function syncOiCompareStudies(
  chartWidget: IChartingLibraryWidget,
  ticker: string,
  genRef: { current: number },
  studyIdsRef: { current: EntityId[] },
  syncedTickerRef: { current: string },
): Promise<void> {
  const chartApi = chartWidget.activeChart()
  if (!chartApi) {
    return
  }

  removeOiCompareStudies(chartApi, studyIdsRef)
  syncedTickerRef.current = ''
  const gen = genRef.current
  // Дать TV убрать пустые панели после removeEntity.
  await new Promise((resolve) => window.setTimeout(resolve, 40))
  if (gen !== genRef.current) {
    return
  }
  collapseNonMainPanes(chartApi)

  if (!getOiServiceToken()) {
    return
  }

  const created: EntityId[] = []
  for (const series of OI_COMPARE_SERIES) {
    if (gen !== genRef.current) {
      removeOiCompareStudies(chartApi, { current: created })
      return
    }
    const oiSymbol = formatOiChartSymbol(series.metric)
    try {
      const id = await chartApi.createStudy(
        'Overlay',
        true,
        false,
        { symbol: oiSymbol },
        {
          style: ChartStyle.Column,
          showPriceLine: false,
          allowExtendTimeScale: true,
          /** Как Volume: полупрозрачные столбцы (rgba уже в цветах). */
          transparency: 50,
          /** На шкале основной серии не дублировать; в легенде панели — лейбл+value. */
          showLabelsOnPriceScale: false,
          showLegendValues: true,
          'columnStyle.upColor': OI_VOLUME_UP_COLOR,
          'columnStyle.downColor': OI_VOLUME_DOWN_COLOR,
          'columnStyle.barColorsOnPrevClose': false,
          /** От нуля вверх/вниз (не как Volume от низа панели). */
          'columnStyle.baselinePosition': 'zero',
        },
        { priceScale: 'new-right', disableUndo: true, checkLimit: false },
      )
      if (gen !== genRef.current) {
        if (id) {
          created.push(id)
        }
        removeOiCompareStudies(chartApi, { current: created })
        return
      }
      if (id) {
        // Сначала все на main — иначе следующий createStudy ловит пустую панель.
        created.push(id)
      }
    } catch (err) {
      console.warn(`OiChart Overlay ${series.metric}:`, err)
    }
  }

  if (gen !== genRef.current) {
    removeOiCompareStudies(chartApi, { current: created })
    return
  }

  // unmergeDown вставляет панель сразу под main → отделяем с конца,
  // чтобы сверху вниз: Нараст физ → Δ физ/юр.
  for (let i = created.length - 1; i >= 0; i -= 1) {
    const id = created[i]
    if (id) {
      moveOverlayToOwnPane(chartApi, id)
    }
  }

  studyIdsRef.current = created
  if (created.length === OI_COMPARE_SERIES.length && gen === genRef.current) {
    syncedTickerRef.current = ticker.trim()
  } else if (created.length > 0 && gen === genRef.current) {
    // Частичный набор — не помечаем synced, чтобы следующий apply добил.
    studyIdsRef.current = created
    syncedTickerRef.current = ''
  }
}

/**
 * TradingView-график страницы ОИ: свечи Alor + Overlay Column (Δ и нарастание).
 * Виджет создаётся один раз; смена тикера — setSymbol без remount.
 */
export function OiChart({
  symbol,
  interval = '60' as ResolutionString,
  height = '100%',
  locale = 'ru',
}: OiChartProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const widgetRef = useRef<IChartingLibraryWidget | null>(null)
  const datafeedRef = useRef<OiAlorDatafeed | null>(null)
  const studyIdsRef = useRef<EntityId[]>([])
  const syncedTickerRef = useRef('')
  const chartReadyOnceRef = useRef(false)
  const propsRef = useRef({ symbol, interval, locale })
  propsRef.current = { symbol, interval, locale }
  const setSymbolGenRef = useRef(0)

  const [tokenMissing, setTokenMissing] = useState(() => !getAlorRefreshToken())
  const [oiTokenMissing, setOiTokenMissing] = useState(() => !getOiServiceToken())
  const [error, setError] = useState<string | null>(null)
  /** Инкремент только при смене Alor-токена — единственный повод пересоздать виджет. */
  const [chartEpoch, setChartEpoch] = useState(0)
  /** Бамп один раз после chartReady. */
  const [chartReadyVersion, setChartReadyVersion] = useState(0)

  useEffect(() => {
    const onTokenChanged = () => {
      setTokenMissing(!getAlorRefreshToken())
      setOiTokenMissing(!getOiServiceToken())
      setChartEpoch((epoch) => epoch + 1)
    }
    window.addEventListener(ALOR_TOKEN_CHANGED_EVENT, onTokenChanged)
    return () => {
      window.removeEventListener(ALOR_TOKEN_CHANGED_EVENT, onTokenChanged)
    }
  }, [])

  useEffect(() => {
    const container = containerRef.current
    if (!container) {
      return
    }

    if (!getAlorRefreshToken()) {
      setTokenMissing(true)
      return
    }

    setTokenMissing(false)
    setError(null)
    setOiTokenMissing(!getOiServiceToken())
    setChartReadyVersion(0)
    chartReadyOnceRef.current = false
    studyIdsRef.current = []
    syncedTickerRef.current = ''

    const {
      symbol: currentSymbol,
      interval: fallbackInterval,
      locale: currentLocale,
    } = propsRef.current
    if (!currentSymbol.trim()) {
      return
    }

    const savedInterval = readSavedOiInterval(fallbackInterval)
    const datafeed = new OiAlorDatafeed()
    datafeed.setBaseTicker(currentSymbol.trim())
    datafeedRef.current = datafeed
    const config: TradingTerminalWidgetOptions = {
      debug: false,
      container,
      symbol: currentSymbol.trim(),
      interval: savedInterval,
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
        /** Имена Overlay не клеить к основной price series на шкале. */
        'scalesProperties.showSymbolLabels': false,
      },
      loading_screen: {
        backgroundColor: 'rgb(16,16,20)',
        foregroundColor: 'rgb(173,177,184)',
      },
      disabled_features: DISABLED_FEATURES,
      enabled_features: ENABLED_FEATURES,
      custom_css_url: `${CHARTING_LIBRARY_PATH}tw-chart-theme.css`,
      auto_save_delay: 1,
      client_id: 'li-screener-oi',
      user_id: 'local',
      /** Не грузим полный layout — иначе снесёт Overlay ОИ; рисунки — отдельно. */
      load_last_chart: false,
      save_load_adapter: createLocalChartSaveLoadAdapter('oi'),
      compare_symbols: oiCompareSymbolsForTicker(currentSymbol.trim()),
      studies_overrides: {
        'overlay.style': ChartStyle.Column,
        'overlay.showPriceLine': false,
        'overlay.showLabelsOnPriceScale': false,
        'overlay.showLegendValues': true,
        'volume.volume.color.0': '#ef5350',
        'volume.volume.color.1': '#26a69a',
        'volume.volume.transparency': 50,
      },
      widgetbar: {
        details: false,
        watchlist: false,
        news: false,
        datawindow: false,
      },
      /** Plus: без меню линии — настройки тикера / уведомления. */
      context_menu: createPlusClickContextMenu(),
    }

    let chartWidget: IChartingLibraryWidget
    try {
      chartWidget = new widget(config)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      return
    }

    widgetRef.current = chartWidget
    let drawingsSaveTimer: number | undefined
    const schedulePersistDrawings = () => {
      if (drawingsSaveTimer != null) {
        window.clearTimeout(drawingsSaveTimer)
      }
      drawingsSaveTimer = window.setTimeout(() => {
        if (widgetRef.current !== chartWidget) {
          return
        }
        persistOiChartDrawings(chartWidget, propsRef.current.symbol)
      }, 300)
    }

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
      // unmergeDown/Overlay не должны повторно бампить ready и крутить remount studies.
      if (chartReadyOnceRef.current) {
        return
      }
      chartReadyOnceRef.current = true
      try {
        chartWidget.activeChart().getTimezoneApi().setTimezone('Europe/Moscow')
      } catch {
        // ignore
      }
      try {
        chartWidget
          .activeChart()
          .onIntervalChanged()
          .subscribe(null, (nextInterval: ResolutionString) => {
            writeSavedOiInterval(String(nextInterval))
          })
      } catch {
        // ignore
      }
      try {
        chartWidget.subscribe('drawing_event', (_id, eventType) => {
          if (
            eventType === 'create' ||
            eventType === 'remove' ||
            eventType === 'move' ||
            eventType === 'points_changed' ||
            eventType === 'properties_changed' ||
            eventType === 'hide' ||
            eventType === 'show'
          ) {
            schedulePersistDrawings()
          }
        })
      } catch {
        // ignore
      }
      try {
        chartWidget.subscribe('onAutoSaveNeeded', () => {
          if (widgetRef.current !== chartWidget) {
            return
          }
          persistOiChartDrawings(chartWidget, propsRef.current.symbol)
          void chartWidget.saveChartToServer({ defaultChartName: 'li-screener-oi' }).catch((err) => {
            console.warn('OiChart auto-save:', err)
          })
        })
      } catch {
        // ignore
      }
      try {
        chartWidget.subscribe('onPlusClick', handlePlusClick)
      } catch (err) {
        console.warn('OiChart onPlusClick:', err)
      }
      setChartReadyVersion((v) => v + 1)
    })

    return () => {
      setSymbolGenRef.current += 1
      chartReadyOnceRef.current = false
      studyIdsRef.current = []
      syncedTickerRef.current = ''
      if (drawingsSaveTimer != null) {
        window.clearTimeout(drawingsSaveTimer)
      }
      try {
        chartWidget.unsubscribe('onPlusClick', handlePlusClick)
      } catch {
        // ignore
      }
      // Финальный снимок перед unmount.
      persistOiChartDrawings(chartWidget, propsRef.current.symbol)
      try {
        chartWidget.remove()
      } catch {
        // already removed
      }
      if (widgetRef.current === chartWidget) {
        widgetRef.current = null
      }
      datafeedRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- symbol меняется через setSymbol
  }, [chartEpoch])

  useEffect(() => {
    const chartWidget = widgetRef.current
    const next = symbol.trim()
    if (!next || !chartWidget || chartReadyVersion <= 0) {
      return
    }
    datafeedRef.current?.setBaseTicker(next)
    setOiTokenMissing(!getOiServiceToken())
    void applyOiSymbolAndStudies(
      chartWidget,
      next,
      setSymbolGenRef,
      studyIdsRef,
      syncedTickerRef,
    )
  }, [symbol, chartReadyVersion])

  useChartAlertLines(widgetRef, symbol, chartReadyVersion)

  const sizeStyle = typeof height === 'number' ? { height } : { height }

  return (
    <div className="relative size-full min-h-0 overflow-hidden bg-tmp-17181e" style={sizeStyle}>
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
      {!tokenMissing && oiTokenMissing ? (
        <div className="absolute inset-x-0 top-0 z-10 bg-amber-500/15 px-3 py-2 text-sm text-amber-200">
          Нет AlgoPack API key — свечи будут без панелей ОИ. Добавьте ключ в Настройках.
        </div>
      ) : null}
      {error ? (
        <div className="absolute inset-x-0 top-0 z-10 bg-destructive/20 px-3 py-2 text-sm text-destructive">
          {error}
        </div>
      ) : null}
      <div ref={containerRef} className="size-full min-h-0" />
    </div>
  )
}
