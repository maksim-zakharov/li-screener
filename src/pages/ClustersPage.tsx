import { lazy, Suspense, useState } from 'react'
import { ClusterChartPanel } from '@/ClusterChart/ClusterChartPanel'
import { Tabs, TabsList, TabsTrigger } from '@max89701/react-bybit-uikit/tabs';
import { cn } from '@/lib/utils'
import { isReplayPageEnabled } from '@/replay-page-access'
import {
  CLUSTER_TAB_SYMBOLS,
  resolveClusterTabSymbol,
  type ClusterTabSymbol,
} from '@/pages/cluster-tab-symbols'

const ClusterChartTestPage = lazy(() =>
  import('@/pages/ClusterChartTestPage/ClusterChartTestPage').then((m) => ({
    default: m.ClusterChartTestPage,
  })),
)

/**
 * Страница «Кластера».
 * Web: live Alor за сегодня (вкладки).
 * Tauri: те же вкладки + календарь (сегодня Alor, прошлые дни — qscalp).
 */
export function ClustersPage() {
  const isTauri = isReplayPageEnabled()
  const [symbol, setSymbol] = useState<ClusterTabSymbol>(CLUSTER_TAB_SYMBOLS[0])

  if (isTauri) {
    return (
      <Suspense
        fallback={
          <div className="p-4 text-sm text-muted-foreground">Загрузка кластеров…</div>
        }
      >
        <ClusterChartTestPage embeddedInClusters />
      </Suspense>
    )
  }

  return (
    <div className="flex h-[calc(100vh-var(--app-chrome-offset,3.5rem))] min-h-0 flex-col gap-2 pt-3 pb-0">
      <Tabs
        value={symbol}
        onValueChange={(v) => setSymbol(resolveClusterTabSymbol(v))}
        className="shrink-0 px-3"
      >
        <TabsList>
          {CLUSTER_TAB_SYMBOLS.map((tab) => (
            <TabsTrigger key={tab} value={tab}>
              {tab}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <ClusterChartPanel key={symbol} symbol={symbol} className={cn('min-h-0 flex-1')} />
    </div>
  )
}
