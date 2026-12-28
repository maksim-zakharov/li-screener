import { lazy, Suspense, useEffect } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { ensureCassandraSession } from '@/api/cassandra.api'
import { useCassandraPositionsSync } from '@/trade/cassandra-trade/useCassandraPositionsSync'
import { ensureMetatraderSession } from '@/api/metatrader.api'
import { ensureVantageSession } from '@/api/vantage.api'
import { YandexMetrikaAlorUser } from '@/analytics/YandexMetrikaAlorUser'
import { YandexMetrikaHits } from '@/analytics/YandexMetrikaHits'
import { AppUpdateBanner } from '@/components/AppUpdateBanner'
import { ChartTickerSettingsDialog } from '@/components/ChartTickerSettingsDialog'
import { ThemeProvider } from '@max89701/react-bybit-uikit/theme-provider'
import { AppLayout } from '@/components/layout/AppLayout'
import { Toaster } from '@max89701/react-bybit-uikit/sonner'
import { isOiPageEnabled } from '@/oi-page-access'
import { isReplayPageEnabled } from '@/replay-page-access'
import { ArbitragesPage } from '@/pages/ArbitragesPage'
import { PerpDexArbsPage } from '@/pages/PerpDexArbsPage/PerpDexArbsPage'
import { BalancesPage } from '@/pages/BalancesPage'
import { ClustersPage } from '@/pages/ClustersPage'
import { HomePage } from '@/pages/HomePage'
import { OiScreenerPage } from '@/pages/OiScreenerPage/OiScreenerPage'
import { OpenInterestPage } from '@/pages/OpenInterestPage'
import { ScalpPage } from '@/pages/ScalpPage/ScalpPage'
import { ScalpTwapOverlayPage } from '@/pages/ScalpPage/ScalpTwapOverlayPage'
import { TradesPage } from '@/pages/TradesPage/TradesPage'
import { isTauriShell } from '@/tauri/is-tauri-shell'
import { useTauriWindowRouteSync } from '@/tauri/useTauriWindowRouteSync'
import { useIsMobile } from '@/useIsMobile'

const BacktestingReplayPage = lazy(() =>
  import('@/pages/BacktestingReplayPage/BacktestingReplayPage').then((m) => ({
    default: m.BacktestingReplayPage,
  })),
)

/** ОИ (TV): только Tauri / Vite DEV и не мобилка. */
function OpenInterestRoute() {
  const isMobile = useIsMobile()
  if (isMobile || !isOiPageEnabled()) {
    return <Navigate to="/" replace />
  }
  return <OpenInterestPage />
}

/** Скринер ОИ (сетка FUTOI): только Tauri / Vite DEV и не мобилка. */
function OiScreenerRoute() {
  const isMobile = useIsMobile()
  if (isMobile || !isOiPageEnabled()) {
    return <Navigate to="/" replace />
  }
  return <OiScreenerPage />
}

/** Replay: только Tauri. */
function ReplayRoute() {
  if (!isReplayPageEnabled()) {
    return <Navigate to="/" replace />
  }
  return (
    <Suspense fallback={<div className="p-4 text-sm text-muted-foreground">Загрузка Replay…</div>}>
      <BacktestingReplayPage />
    </Suspense>
  )
}

/** Балансы: только Tauri. */
function BalancesRoute() {
  if (!isTauriShell()) {
    return <Navigate to="/" replace />
  }
  return <BalancesPage />
}

/** Пишет текущий маршрут окна в layout Tauri. */
function TauriWindowRouteSync() {
  useTauriWindowRouteSync()
  return null
}

/** Корневой роутер приложения (HashRouter для GitHub Pages). */
function App() {
  useCassandraPositionsSync()
  /** После рестарта Tauri — тихий логин MT5 / Vantage / Cassandra. */
  useEffect(() => {
    if (!isTauriShell()) {
      return
    }
    void ensureMetatraderSession()
    void ensureVantageSession()
    void ensureCassandraSession()
  }, [])

  return (
    <ThemeProvider defaultTheme="dark" storageKey="li-screener-ui-theme">
      <HashRouter>
        <TauriWindowRouteSync />
        <YandexMetrikaHits />
        <YandexMetrikaAlorUser />
        <Routes>
          <Route path="scalp-twap" element={<ScalpTwapOverlayPage />} />
          <Route element={<AppLayout />}>
            <Route index element={<HomePage />} />
            <Route path="arbitrages" element={<ArbitragesPage />} />
            <Route path="arbitrage-perpdex" element={<PerpDexArbsPage />} />
            <Route path="arbitrage-perpdex/:pairSlug" element={<PerpDexArbsPage />} />
            <Route path="clusters" element={<ClustersPage />} />
            <Route path="trades" element={<TradesPage />} />
            <Route path="scalp" element={<ScalpPage />} />
            <Route path="oi" element={<OpenInterestRoute />} />
            <Route path="oi-screener" element={<OiScreenerRoute />} />
            <Route path="balances" element={<BalancesRoute />} />
            <Route path="replay" element={<ReplayRoute />} />
            {/* Старый путь → объединённые «Кластера» */}
            <Route path="cluster-chart" element={<Navigate to="/clusters" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </HashRouter>
      <ChartTickerSettingsDialog />
      <AppUpdateBanner />
      <Toaster position="top-center" />
    </ThemeProvider>
  )
}

export default App
