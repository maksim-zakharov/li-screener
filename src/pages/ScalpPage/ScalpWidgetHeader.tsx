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
  /** Брокер торговли в шапке стакана */
  brokerLabel?: string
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
  /** Несколько кнопок слева от крестика */
  extraActions?: readonly ScalpWidgetHeaderAction[]
  /** Произвольный блок слева от крестика (фильтр ленты) */
  trailing?: ReactNode
}

/**
 * Общая низкая шапка виджета скальпа: тикер и закрытие.
 */
export function ScalpWidgetHeader({
  symbol,
  brokerLabel,
  closeLabel,
  onRemove,
  className,
  onPointerDown,
  extraAction,
  extraActions,
  trailing,
}: ScalpWidgetHeaderProps) {
  const actions = extraActions ?? (extraAction ? [extraAction] : [])
  return (
    <header
      className={cn('flex h-5 shrink-0 items-center gap-1 border-b border-border px-1.5', className)}
      onPointerDown={onPointerDown}
    >
      <span className="min-w-0 flex-1 truncate text-[11px] font-semibold leading-none tabular-nums">{symbol}</span>
      {brokerLabel ? (
        <span className="shrink-0 truncate text-[10px] leading-none text-muted-foreground">{brokerLabel}</span>
      ) : null}
      {actions.map((action) => (
        <button
          key={action.label}
          type="button"
          className="inline-flex size-4 items-center justify-center text-muted-foreground hover:bg-accent hover:text-foreground"
          aria-label={action.label}
          onClick={action.onClick}
        >
          {action.icon}
        </button>
      ))}
      {trailing}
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
