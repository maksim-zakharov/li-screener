import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { HubDiagnosticsDialog } from '@/components/HubDiagnosticsDialog'
import { SettingsDialog } from '@/components/SettingsDialog'
import {
  AppHeader as AppHeaderChrome,
  AppHeaderActions,
  AppHeaderNav,
  AppHeaderNavLink,
  appHeaderNavLinkClassName,
  APP_CHROME_OFFSET_DEFAULT,
  APP_CHROME_OFFSET_VAR,
} from '@/components/ui/app-header'
import { cn } from '@/lib/utils'
import { isOiPageEnabled } from '@/oi-page-access'
import { isReplayPageEnabled } from '@/replay-page-access'
import { isTauriShell } from '@/tauri/is-tauri-shell'
import { useIsMobile } from '@/useIsMobile'

export { APP_CHROME_OFFSET_VAR } from '@/components/ui/app-header'

/** Пункт навигации шапки. */
export interface AppHeaderNavItem {
  /** Путь маршрута */
  to: string
  /** Подпись */
  label: string
  /** Точное совпадение пути (для `/`) */
  end?: boolean
}

const DEFAULT_NAV_ITEMS: AppHeaderNavItem[] = [
  { to: '/', label: 'Графики', end: true },
  { to: '/arbitrages', label: 'Арбитражи' },
  { to: '/arbitrage-perpdex', label: 'PerpDex' },
  { to: '/clusters', label: 'Кластера' },
  { to: '/trades', label: 'Сделки' },
  { to: '/scalp', label: 'Скальп' },
  { to: '/oi', label: 'ОИ' },
  { to: '/oi-screener', label: 'Скринер ОИ' },
  { to: '/balances', label: 'Балансы' },
  { to: '/replay', label: 'Replay' },
]

interface AppHeaderProps {
  /** Пункты навигации; по умолчанию — шаблон LI Screener */
  items?: AppHeaderNavItem[]
}

/**
 * Продуктовая шапка LI Screener на базе kit `AppHeader`.
 */
export function AppHeader({ items = DEFAULT_NAV_ITEMS }: AppHeaderProps) {
  const location = useLocation()
  const isMobile = useIsMobile()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false)
  /** Диагностика хабов — только desktop Tauri. */
  const showDiagnostics = isTauriShell()
  const navItems = useMemo(() => {
    const showOi = isOiPageEnabled() && !isMobile
    const showReplay = isReplayPageEnabled()
    const showBalances = isTauriShell()
    return items.filter((item) => {
      if (item.to === '/oi' || item.to === '/oi-screener') return showOi
      if (item.to === '/replay') return showReplay
      if (item.to === '/balances') return showBalances
      return true
    })
  }, [items, isMobile])

  useEffect(() => {
    // Шапка: 3rem + safe-area-top + 0.5rem (запас под iOS blur) + pt-1 контента + Tauri.
    const offset = `calc(${APP_CHROME_OFFSET_DEFAULT} + env(safe-area-inset-top, 0px) + 0.5rem + var(--tauri-titlebar-h, 0px))`
    document.documentElement.style.setProperty(APP_CHROME_OFFSET_VAR, offset)
    return () => {
      document.documentElement.style.removeProperty(APP_CHROME_OFFSET_VAR)
    }
  }, [])

  const isItemActive = (item: AppHeaderNavItem) => {
    if (item.end) {
      return location.pathname === item.to
    }
    return location.pathname === item.to || location.pathname.startsWith(`${item.to}/`)
  }

  return (
    <>
      <AppHeaderChrome>
        <AppHeaderNav>
          {navItems.map((item) => (
            <AppHeaderNavLink key={item.to} asChild active={isItemActive(item)}>
              <Link to={item.to}>{item.label}</Link>
            </AppHeaderNavLink>
          ))}
        </AppHeaderNav>
        <AppHeaderActions>
          {showDiagnostics ? (
            <button
              type="button"
              className={cn(appHeaderNavLinkClassName(diagnosticsOpen), 'cursor-pointer')}
              onClick={() => setDiagnosticsOpen(true)}
            >
              Диагностика
            </button>
          ) : null}
          <button
            type="button"
            className={cn(appHeaderNavLinkClassName(settingsOpen), 'cursor-pointer')}
            onClick={() => setSettingsOpen(true)}
          >
            Настройки
          </button>
        </AppHeaderActions>
      </AppHeaderChrome>
      {showDiagnostics ? (
        <HubDiagnosticsDialog open={diagnosticsOpen} onOpenChange={setDiagnosticsOpen} />
      ) : null}
      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        onOpenDiagnostics={showDiagnostics ? () => setDiagnosticsOpen(true) : undefined}
      />
    </>
  )
}
