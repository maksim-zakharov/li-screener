import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { YandexMetrikaAlorUser } from '@/analytics/YandexMetrikaAlorUser'
import { YandexMetrikaHits } from '@/analytics/YandexMetrikaHits'
import { AppUpdateBanner } from '@/components/AppUpdateBanner'
import { ChartTickerSettingsDialog } from '@/components/ChartTickerSettingsDialog'
import { ThemeProvider } from '@/components/theme-provider'
import { AppLayout } from '@/components/layout/AppLayout'
import { Toaster } from '@/components/ui/sonner'
import { isOiPageEnabled } from '@/oi-page-access'
import { ArbitragesPage } from '@/pages/ArbitragesPage'
import { ClustersPage } from '@/pages/ClustersPage'
import { HomePage } from '@/pages/HomePage'
import { OpenInterestPage } from '@/pages/OpenInterestPage'
import { useIsMobile } from '@/useIsMobile'

/** ОИ: только Tauri / Vite DEV и не мобилка. */
function OpenInterestRoute() {
  const isMobile = useIsMobile()
  if (isMobile || !isOiPageEnabled()) {
    return <Navigate to="/" replace />
  }
  return <OpenInterestPage />
}

/** Корневой роутер приложения (HashRouter для GitHub Pages). */
function App() {
  return (
    <ThemeProvider defaultTheme="dark" storageKey="li-screener-ui-theme">
      <HashRouter>
        <YandexMetrikaHits />
        <YandexMetrikaAlorUser />
        <Routes>
          <Route element={<AppLayout />}>
            <Route index element={<HomePage />} />
            <Route path="arbitrages" element={<ArbitragesPage />} />
            <Route path="clusters" element={<ClustersPage />} />
            <Route path="oi" element={<OpenInterestRoute />} />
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
