import { Outlet } from 'react-router-dom'
import { AppHeader } from '@/components/AppHeader'
import { cn } from '@/lib/utils'
import { TauriTitleBar } from '@/tauri/TauriTitleBar'
import { isTauriShell } from '@/tauri/is-tauri-shell'

/** Общий каркас: Tauri title bar + шапка + контент на всю оставшуюся высоту. */
export function AppLayout() {
  const tauriShell = isTauriShell()

  return (
    <div
      className={cn(
        'flex flex-col overflow-hidden bg-background text-foreground',
        // Web/PWA: edge-to-edge (как crypto-arbs). Иначе на iPhone h-svh короче экрана,
        // а MobileBottomNav ещё добавляет safe-area → снизу двойной «пустой» отступ.
        tauriShell ? 'h-svh' : 'fixed inset-0',
      )}
    >
      {tauriShell ? <TauriTitleBar /> : null}
      {/*
        Отдельный слой под title bar + overflow-hidden:
        иначе выезжающая шапка может рисоваться поверх тулбара.
      */}
      <div className="relative z-0 flex min-h-0 flex-1 flex-col overflow-hidden">
        <AppHeader />
        <main className="flex min-h-0 flex-1 flex-col pt-1">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
