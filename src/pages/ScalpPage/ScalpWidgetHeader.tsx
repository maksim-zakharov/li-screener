import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Доп. кнопка шапки слева от закрытия. */
export interface ScalpWidgetHeaderAction {
  /** Подпись для a11y */
  label: string
  /** Клик */
  onClick: () => void
  /** Иконка */
  icon: ReactNode
}

interface ScalpWidgetHeaderProps {
  /** Тикер */
  symbol: string
  /** Подпись кнопки закрытия */
  closeLabel: string
  /** Закрыть виджет */
  onRemove: () => void
  /** Дополнительные классы шапки */
  className?: string
  /** Pointer down по шапке */
  onPointerDown?: (event: ReactPointerEvent<HTMLElement>) => void
  /** Кнопка слева от крестика */
  extraAction?: ScalpWidgetHeaderAction
}

/**
 * Общая низкая шапка виджета скальпа: тикер и закрытие.
 */
export function ScalpWidgetHeader({
  symbol,
  closeLabel,
  onRemove,
  className,
  onPointerDown,
  extraAction,
}: ScalpWidgetHeaderProps) {
  return (
    <header
      className={cn('flex h-5 shrink-0 items-center gap-1 border-b border-border px-1.5', className)}
      onPointerDown={onPointerDown}
    >
      <span className="min-w-0 flex-1 truncate text-[11px] font-semibold leading-none tabular-nums">{symbol}</span>
      {extraAction ? (
        <button
          type="button"
          className="inline-flex size-4 items-center justify-center text-muted-foreground hover:bg-accent hover:text-foreground"
          aria-label={extraAction.label}
          onClick={extraAction.onClick}
        >
          {extraAction.icon}
        </button>
      ) : null}
      <button
        type="button"
        className="inline-flex size-4 items-center justify-center text-muted-foreground hover:bg-accent hover:text-foreground"
        aria-label={closeLabel}
        onClick={onRemove}
      >
        <X className="size-3" />
      </button>
    </header>
  )
}
