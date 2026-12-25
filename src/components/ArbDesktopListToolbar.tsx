import { List } from 'lucide-react'
import { Button } from '@max89701/react-bybit-uikit/button'

interface ArbDesktopListToolbarProps {
  /** Список сейчас виден */
  listVisible: boolean
  /** Переключить видимость списка */
  onToggleList: () => void
}

/**
 * Правый вертикальный тулбар арбитражей: кнопка скрытия списка.
 * Кнопки — из кита (`Button` variant="icon"), как на фронте /arbitrage.
 */
export function ArbDesktopListToolbar({
  listVisible,
  onToggleList,
}: ArbDesktopListToolbarProps) {
  const title = listVisible ? 'Скрыть список' : 'Показать список'

  return (
    <div
      role="toolbar"
      aria-label="Панель списка арбитражей"
      className="flex w-[52px] shrink-0 flex-col items-center gap-2 rounded-tl-[2px] bg-card py-2"
    >
      <Button
        type="button"
        variant="icon"
        size="icon-sm"
        className="size-7 font-normal"
        data-active={listVisible || undefined}
        aria-pressed={listVisible}
        onClick={onToggleList}
        title={title}
        aria-label={title}
      >
        <List className="size-7" strokeWidth={1} />
      </Button>
    </div>
  )
}
