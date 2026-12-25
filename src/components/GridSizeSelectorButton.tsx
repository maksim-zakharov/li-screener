import type { ComponentProps } from 'react'
import { Grid3x3 } from 'lucide-react'
import { Button } from '@max89701/react-bybit-uikit/button'
import { Popover, PopoverContent, PopoverTrigger } from '@max89701/react-bybit-uikit/popover'
import {
  GridSizeSelector,
  type GridSize,
} from '@/components/GridSizeSelector'
import { cn } from '@/lib/utils'

interface GridSizeSelectorButtonProps {
  /** Текущий выбранный размер сетки */
  value: GridSize
  /** Callback при выборе размера */
  onSelect: (size: GridSize) => void
  /** Максимальное количество строк */
  maxRows?: number
  /** Максимальное количество столбцов */
  maxCols?: number
  /** Компактный вид (иконка без подписи) */
  compact?: boolean
  /** Вариант кнопки-триггера */
  triggerVariant?: ComponentProps<typeof Button>['variant']
  /** Доп. классы на кнопку-триггер */
  triggerClassName?: string
}

/**
 * Кнопка выбора размера сетки (popover с GridSizeSelector).
 */
export function GridSizeSelectorButton({
  value,
  onSelect,
  maxRows = 10,
  maxCols = 10,
  compact = false,
  triggerVariant = 'outline',
  triggerClassName,
}: GridSizeSelectorButtonProps) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant={triggerVariant}
          size={compact ? 'icon' : 'default'}
          className={cn(compact ? 'shrink-0' : 'justify-between font-normal', triggerClassName)}
          title="Сетка"
          aria-label="Размер сетки"
        >
          <Grid3x3 className={compact ? 'h-4 w-4' : undefined} />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto overflow-hidden p-0" align="end" side="bottom">
        <GridSizeSelector value={value} onSelect={onSelect} maxRows={maxRows} maxCols={maxCols} />
      </PopoverContent>
    </Popover>
  )
}

export default GridSizeSelectorButton
