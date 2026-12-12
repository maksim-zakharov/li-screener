import { useCallback, useEffect, useState, type MouseEvent, type ReactNode } from 'react'
import { getCurrentWindow, type Window as TauriWindow } from '@tauri-apps/api/window'
import { Minus, Square, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { isTauriShell } from '@/tauri/is-tauri-shell'

/**
 * Безопасный доступ к текущему окну Tauri.
 * `VITE_TAURI=1` включает shell-режим и без `__TAURI_INTERNALS__` (браузерный DEV) —
 * прямой `getCurrentWindow()` тогда падает на `.metadata` и роняет всё дерево React.
 */
function tryGetCurrentWindow(): TauriWindow | null {
  if (typeof window === 'undefined') return null
  const internals = (
    window as typeof window & { __TAURI_INTERNALS__?: { metadata?: unknown } }
  ).__TAURI_INTERNALS__
  if (internals?.metadata == null) return null
  try {
    return getCurrentWindow()
  } catch {
    return null
  }
}

/** Высота кастомного title bar (совпадает с CSS `--tauri-titlebar-h`). */
export const TAURI_TITLE_BAR_H_PX = 24

/** CSS-переменная высоты title bar — суммируется с `--app-chrome-offset`. */
export const TAURI_TITLE_BAR_H_VAR = '--tauri-titlebar-h'

export interface TauriTitleBarViewProps {
  /** Текст в шапке */
  title?: string
  /** Окно развернуто */
  maximized?: boolean
  /** className корня */
  className?: string
  /** Drag */
  onDragMouseDown?: (event: MouseEvent) => void
  /** Double-click по шапке */
  onTitleDoubleClick?: () => void
  /** Свернуть */
  onMinimize?: () => void
  /** Развернуть / восстановить */
  onToggleMaximize?: () => void
  /** Закрыть */
  onClose?: () => void
}

/**
 * Презентационный title bar (без Tauri API).
 */
export function TauriTitleBarView({
  title = 'LI Screener',
  maximized = false,
  className,
  onDragMouseDown,
  onTitleDoubleClick,
  onMinimize,
  onToggleMaximize,
  onClose,
}: TauriTitleBarViewProps) {
  return (
    <div
      className={cn(
        'relative z-[60] flex h-6 w-full shrink-0 select-none items-center border-b border-border/40 bg-tmp-17181e',
        className,
      )}
      onMouseDown={onDragMouseDown}
      onDoubleClick={onTitleDoubleClick}
      data-tauri-drag-region
    >
      <div className="flex min-w-0 flex-1 items-center gap-2 px-2">
        <span className="truncate text-[11px] font-medium leading-none text-muted-foreground">
          {title}
        </span>
      </div>
      <div className="flex h-full shrink-0" data-tauri-no-drag>
        <TitleBarButton aria-label="Свернуть" onClick={() => onMinimize?.()}>
          <Minus className="size-3" strokeWidth={1.75} />
        </TitleBarButton>
        <TitleBarButton
          aria-label={maximized ? 'Восстановить' : 'Развернуть'}
          onClick={() => onToggleMaximize?.()}
        >
          <Square className="size-2.5" strokeWidth={1.75} />
        </TitleBarButton>
        <TitleBarButton aria-label="Закрыть" danger onClick={() => onClose?.()}>
          <X className="size-3" strokeWidth={1.75} />
        </TitleBarButton>
      </div>
    </div>
  )
}

/**
 * Frameless title bar для Tauri (Windows): drag + min/max/close.
 * Вне Tauri не рендерится.
 */
export function TauriTitleBar() {
  const [title, setTitle] = useState('LI Screener')
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    if (!isTauriShell()) return
    const root = document.documentElement
    root.style.setProperty(TAURI_TITLE_BAR_H_VAR, `${TAURI_TITLE_BAR_H_PX}px`)
    return () => {
      root.style.removeProperty(TAURI_TITLE_BAR_H_VAR)
    }
  }, [])

  useEffect(() => {
    if (!isTauriShell()) return
    let cancelled = false
    const win = tryGetCurrentWindow()
    if (!win) return

    const sync = async () => {
      try {
        const [nextTitle, nextMax] = await Promise.all([win.title(), win.isMaximized()])
        if (cancelled) return
        if (nextTitle.trim()) setTitle(nextTitle)
        setMaximized(nextMax)
      } catch {
        // ignore
      }
    }

    void sync()
    const unsubs: Array<() => void> = []
    void win
      .onResized(() => {
        void win.isMaximized().then((v) => {
          if (!cancelled) setMaximized(v)
        })
      })
      .then((unsub) => {
        if (cancelled) unsub()
        else unsubs.push(unsub)
      })

    const onVisibility = () => {
      void sync()
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisibility)
      for (const unsub of unsubs) unsub()
    }
  }, [])

  const onDragMouseDown = useCallback((event: MouseEvent) => {
    if (event.button !== 0) return
    const target = event.target as HTMLElement | null
    if (target?.closest('[data-tauri-no-drag]')) return
    void tryGetCurrentWindow()
      ?.startDragging()
      .catch(() => undefined)
  }, [])

  const onTitleDoubleClick = useCallback(() => {
    void tryGetCurrentWindow()
      ?.toggleMaximize()
      .catch(() => undefined)
  }, [])

  const onMinimize = useCallback(() => {
    void tryGetCurrentWindow()
      ?.minimize()
      .catch(() => undefined)
  }, [])

  const onToggleMaximize = useCallback(() => {
    void tryGetCurrentWindow()
      ?.toggleMaximize()
      .catch(() => undefined)
  }, [])

  const onClose = useCallback(() => {
    void tryGetCurrentWindow()
      ?.close()
      .catch(() => undefined)
  }, [])

  if (!isTauriShell()) return null

  return (
    <TauriTitleBarView
      title={title}
      maximized={maximized}
      onDragMouseDown={onDragMouseDown}
      onTitleDoubleClick={onTitleDoubleClick}
      onMinimize={onMinimize}
      onToggleMaximize={onToggleMaximize}
      onClose={onClose}
    />
  )
}

interface TitleBarButtonProps {
  /** a11y */
  'aria-label': string
  /** Клик */
  onClick: () => void
  /** Красный hover (закрыть) */
  danger?: boolean
  children: ReactNode
}

function TitleBarButton({
  'aria-label': ariaLabel,
  onClick,
  danger = false,
  children,
}: TitleBarButtonProps) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      className={cn(
        'inline-flex h-full w-9 cursor-pointer items-center justify-center text-muted-foreground transition-colors [&_svg]:stroke-current',
        danger
          ? 'hover:bg-destructive hover:text-white'
          : 'hover:bg-white/10 hover:text-foreground',
      )}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {children}
    </button>
  )
}
