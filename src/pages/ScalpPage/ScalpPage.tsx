import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { AppWindowPlus, AudioLines, ChartCandlestick, List, ListPlus, Rows3, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ScalpInstrumentSearchDialog } from '@/pages/ScalpPage/ScalpInstrumentSearchDialog'
import type { ScalpInstrumentRow } from '@/pages/ScalpPage/scalp-instrument-catalog'
import type { ScalpTradeBroker } from '@/pages/ScalpPage/scalp-trade-broker'
import { ScalpWorkspaceCanvas } from '@/pages/ScalpPage/ScalpWorkspaceCanvas'
import {
  createDefaultScalpChartFloatLayout,
  createDefaultScalpTwapFloatLayout,
  nextScalpChartZ,
  undockChartsForMissingOrderbooks,
} from '@/pages/ScalpPage/scalp-chart-layout'
import {
  createScalpTab,
  createScalpWidgetId,
  isScalpNarrowOverlayKind,
  isScalpOverlayKind,
  loadScalpWorkspace,
  pushScalpRecent,
  saveScalpWorkspace,
  type ScalpChartLayout,
  type ScalpTab,
  type ScalpWidgetKind,
  type ScalpWorkspaceState,
} from '@/pages/ScalpPage/scalp-workspace-storage'
import { DEFAULT_TRADE_CARD_FILTERS, type TradeCardFilters } from '@/pages/TradesPage/trade-filters'

type PendingAdd = {
  tabId: string
  kind: ScalpWidgetKind
}

/**
 * Страница «Скальп»: вкладки снизу, на пустой вкладке — стакан, график, TWAP и лента.
 */
export function ScalpPage() {
  const [workspace, setWorkspace] = useState<ScalpWorkspaceState>(() => loadScalpWorkspace())
  const [pendingAdd, setPendingAdd] = useState<PendingAdd | null>(null)

  const activeTab = useMemo(
    () => workspace.tabs.find((tab) => tab.id === workspace.activeTabId) ?? workspace.tabs[0],
    [workspace],
  )

  useEffect(() => {
    saveScalpWorkspace(workspace)
  }, [workspace])

  const openPicker = (kind: ScalpWidgetKind) => {
    if (!activeTab) return
    setPendingAdd({ tabId: activeTab.id, kind })
  }

  const addWidgetToTab = (
    tabId: string,
    kind: ScalpWidgetKind,
    symbol: string,
    tradeBroker: ScalpTradeBroker,
  ) => {
    setWorkspace((prev) => ({
      ...prev,
      tabs: prev.tabs.map((tab) => {
        if (tab.id !== tabId) return tab
        const overlayCount = tab.widgets.filter((widget) => isScalpOverlayKind(widget.kind)).length
        const z = nextScalpChartZ(tab.widgets)
        return {
          ...tab,
          widgets: [
            ...tab.widgets,
            {
              id: createScalpWidgetId(),
              kind,
              symbol,
              tradeBroker,
              chartLayout:
                kind === 'chart'
                  ? createDefaultScalpChartFloatLayout(overlayCount, z)
                  : isScalpNarrowOverlayKind(kind)
                    ? createDefaultScalpTwapFloatLayout(overlayCount, z)
                    : undefined,
              tapeFilters: kind === 'tape' ? { ...DEFAULT_TRADE_CARD_FILTERS } : undefined,
            },
          ],
        }
      }),
    }))
  }

  const onInstrumentSelected = (row: ScalpInstrumentRow, tradeBroker: ScalpTradeBroker) => {
    if (!pendingAdd) return
    const symbol = row.symbol.trim()
    if (!symbol) return
    pushScalpRecent(symbol)
    const tabId = pendingAdd.tabId
    const kind = pendingAdd.kind
    setPendingAdd(null)
    addWidgetToTab(tabId, kind, symbol, kind === 'orderbook' ? tradeBroker : 'alor')
  }

  const removeWidget = (tabId: string, widgetId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      tabs: prev.tabs.map((tab) =>
        tab.id === tabId
          ? {
              ...tab,
              widgets: undockChartsForMissingOrderbooks(tab.widgets.filter((widget) => widget.id !== widgetId)),
            }
          : tab,
      ),
    }))
  }

  const updateTapeFilters = (tabId: string, widgetId: string, tapeFilters: TradeCardFilters) => {
    setWorkspace((prev) => ({
      ...prev,
      tabs: prev.tabs.map((tab) =>
        tab.id === tabId
          ? {
              ...tab,
              widgets: tab.widgets.map((widget) =>
                widget.id === widgetId && widget.kind === 'tape' ? { ...widget, tapeFilters } : widget,
              ),
            }
          : tab,
      ),
    }))
  }

  const updateChartLayout = (tabId: string, widgetId: string, layout: ScalpChartLayout) => {
    setWorkspace((prev) => ({
      ...prev,
      tabs: prev.tabs.map((tab) =>
        tab.id === tabId
          ? {
              ...tab,
              widgets: tab.widgets.map((widget) =>
                widget.id === widgetId && isScalpOverlayKind(widget.kind)
                  ? { ...widget, chartLayout: layout }
                  : widget,
              ),
            }
          : tab,
      ),
    }))
  }

  const addTab = () => {
    setWorkspace((prev) => {
      const tab = createScalpTab(prev.tabs.length + 1)
      return { activeTabId: tab.id, tabs: [...prev.tabs, tab] }
    })
  }

  const closeTab = (tabId: string) => {
    setWorkspace((prev) => {
      if (prev.tabs.length <= 1) return prev
      const tabs = prev.tabs.filter((tab) => tab.id !== tabId)
      const activeTabId = prev.activeTabId === tabId ? tabs[tabs.length - 1]!.id : prev.activeTabId
      return { activeTabId, tabs }
    })
  }

  const selectTab = (tabId: string) => {
    setWorkspace((prev) => ({ ...prev, activeTabId: tabId }))
  }

  const renameTab = (tabId: string, title: string) => {
    const nextTitle = title.trim()
    if (!nextTitle) return
    setWorkspace((prev) => ({
      ...prev,
      tabs: prev.tabs.map((tab) => (tab.id === tabId ? { ...tab, title: nextTitle } : tab)),
    }))
  }

  if (!activeTab) {
    return null
  }

  const empty = activeTab.widgets.length === 0

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background gap-1">
      <div className="relative min-h-0 flex-1">
        {empty ? (
          <EmptyTabActions
            onAddOrderbook={() => openPicker('orderbook')}
            onAddChart={() => openPicker('chart')}
            onAddTwap={() => openPicker('twap')}
            onAddTape={() => openPicker('tape')}
          />
        ) : (
          <ScalpWorkspaceCanvas
            widgets={activeTab.widgets}
            onRemoveWidget={(widgetId) => removeWidget(activeTab.id, widgetId)}
            onChartLayoutChange={(widgetId, layout) => updateChartLayout(activeTab.id, widgetId, layout)}
            onTapeFiltersChange={(widgetId, filters) => updateTapeFilters(activeTab.id, widgetId, filters)}
          />
        )}
      </div>

      <ScalpTabBar
        tabs={workspace.tabs}
        activeTabId={activeTab.id}
        onSelect={selectTab}
        onAdd={addTab}
        onAddOrderbook={() => openPicker('orderbook')}
        onAddChart={() => openPicker('chart')}
        onAddTwap={() => openPicker('twap')}
        onAddTape={() => openPicker('tape')}
        onClose={closeTab}
        onRename={renameTab}
      />

      <ScalpInstrumentSearchDialog
        open={pendingAdd != null}
        widgetKind={pendingAdd?.kind ?? 'orderbook'}
        onOpenChange={(open) => {
          if (!open) setPendingAdd(null)
        }}
        onSelect={onInstrumentSelected}
      />
    </div>
  )
}

function EmptyTabActions({
  onAddOrderbook,
  onAddChart,
  onAddTwap,
  onAddTape,
}: {
  onAddOrderbook: () => void
  onAddChart: () => void
  onAddTwap: () => void
  onAddTape: () => void
}) {
  return (
    <div className="flex h-full items-center justify-center gap-3">
      <AddWidgetButton label="Добавить стакан" onClick={onAddOrderbook} icon="orderbook" />
      <AddWidgetButton label="Добавить график" onClick={onAddChart} icon="chart" />
      <AddWidgetButton label="Добавить TWAP" onClick={onAddTwap} icon="twap" />
      <AddWidgetButton label="Добавить ленту" onClick={onAddTape} icon="tape" />
    </div>
  )
}

function AddWidgetButton({
  label,
  onClick,
  icon,
}: {
  label: string
  onClick: () => void
  icon: 'orderbook' | 'chart' | 'twap' | 'tape'
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className="inline-flex size-10 items-center justify-center rounded border border-border bg-card text-muted-foreground shadow-xs hover:bg-accent hover:text-foreground"
      onClick={onClick}
    >
      {icon === 'orderbook' ? (
        <List className="size-5" />
      ) : icon === 'chart' ? (
        <ChartCandlestick className="size-5" />
      ) : icon === 'twap' ? (
        <AudioLines className="size-5" />
      ) : (
        <Rows3 className="size-5" />
      )}
    </button>
  )
}

function ScalpTabBar({
  tabs,
  activeTabId,
  onSelect,
  onAdd,
  onAddOrderbook,
  onAddChart,
  onAddTwap,
  onAddTape,
  onClose,
  onRename,
}: {
  tabs: readonly ScalpTab[]
  activeTabId: string
  onSelect: (tabId: string) => void
  onAdd: () => void
  onAddOrderbook: () => void
  onAddChart: () => void
  onAddTwap: () => void
  onAddTape: () => void
  onClose: (tabId: string) => void
  onRename: (tabId: string, title: string) => void
}) {
  const [editingTabId, setEditingTabId] = useState<string | null>(null)
  const [draftTitle, setDraftTitle] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)
  const skipBlurCommitRef = useRef(false)

  useEffect(() => {
    if (!editingTabId) return
    const input = inputRef.current
    if (!input) return
    input.focus()
    input.select()
  }, [editingTabId])

  const startRename = (tab: ScalpTab) => {
    onSelect(tab.id)
    setEditingTabId(tab.id)
    setDraftTitle(tab.title)
  }

  const commitRename = () => {
    if (skipBlurCommitRef.current) {
      skipBlurCommitRef.current = false
      return
    }
    if (!editingTabId) return
    onRename(editingTabId, draftTitle)
    setEditingTabId(null)
  }

  const cancelRename = () => {
    skipBlurCommitRef.current = true
    setEditingTabId(null)
  }

  const onTitleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      commitRename()
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      cancelRename()
    }
  }

  return (
    <div className="flex h-8 shrink-0 items-stretch bg-card">
      <div className="flex min-w-0 flex-1 items-stretch overflow-x-auto">
        {tabs.map((tab) => {
          const active = tab.id === activeTabId
          const editing = tab.id === editingTabId
          return (
            <div
              key={tab.id}
              className={cn(
                'group flex shrink-0 items-center border-r border-border',
                active ? 'bg-tmp-17181e text-foreground' : 'text-muted-foreground hover:bg-accent/40',
              )}
            >
              {editing ? (
                <input
                  ref={inputRef}
                  value={draftTitle}
                  aria-label="Название вкладки"
                  className="mx-1 h-6 min-w-[5.5rem] max-w-[12rem] rounded border border-primary bg-background px-1.5 text-xs text-foreground outline-none"
                  onChange={(event) => setDraftTitle(event.target.value)}
                  onBlur={commitRename}
                  onKeyDown={onTitleKeyDown}
                />
              ) : (
                <button
                  type="button"
                  className="h-full px-3 text-xs"
                  onClick={() => onSelect(tab.id)}
                  onDoubleClick={() => startRename(tab)}
                >
                  {tab.title}
                </button>
              )}
              {tabs.length > 1 && !editing ? (
                <button
                  type="button"
                  className="mr-1 inline-flex size-5 items-center justify-center rounded opacity-0 hover:bg-accent group-hover:opacity-100"
                  aria-label={`Закрыть ${tab.title}`}
                  onClick={() => onClose(tab.id)}
                >
                  <X className="size-3" />
                </button>
              ) : null}
            </div>
          )
        })}
      </div>
      <button
        type="button"
        className="inline-flex w-8 items-center justify-center border-l border-border text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
        aria-label="Добавить стакан"
        title="Добавить стакан"
        onClick={onAddOrderbook}
      >
        <ListPlus className="size-4" />
      </button>
      <button
        type="button"
        className="inline-flex w-8 items-center justify-center text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
        aria-label="Добавить график"
        title="Добавить график"
        onClick={onAddChart}
      >
        <ChartCandlestick className="size-4" />
      </button>
      <button
        type="button"
        className="inline-flex w-8 items-center justify-center text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
        aria-label="Добавить TWAP"
        title="Добавить TWAP"
        onClick={onAddTwap}
      >
        <AudioLines className="size-4" />
      </button>
      <button
        type="button"
        className="inline-flex w-8 items-center justify-center text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
        aria-label="Добавить ленту"
        title="Добавить ленту"
        onClick={onAddTape}
      >
        <Rows3 className="size-4" />
      </button>
      <button
        type="button"
        className="inline-flex w-8 items-center justify-center text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
        aria-label="Новая вкладка"
        title="Новая вкладка"
        onClick={onAdd}
      >
        <AppWindowPlus className="size-4" />
      </button>
    </div>
  )
}
