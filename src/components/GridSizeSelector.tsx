import { useEffect, useState } from 'react'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@max89701/react-bybit-uikit/tooltip'

/** Размер сетки (строки × столбцы). */
export interface GridSize {
  /** Число строк */
  rows: number
  /** Число столбцов */
  cols: number
}

interface GridSizeSelectorProps {
  /** Текущий размер */
  value?: GridSize
  /** Выбор размера */
  onSelect: (size: GridSize) => void
  /** Макс. строк */
  maxRows?: number
  /** Макс. столбцов */
  maxCols?: number
}

/**
 * Матрица выбора размера сетки (как в smartmoney-client).
 */
export function GridSizeSelector({
  value,
  onSelect,
  maxRows = 10,
  maxCols = 10,
}: GridSizeSelectorProps) {
  const [hovered, setHovered] = useState<GridSize | null>(null)
  const [selected, setSelected] = useState<GridSize | null>(null)

  useEffect(() => {
    if (value) {
      setSelected(value)
    }
  }, [value?.cols, value?.rows])

  return (
    <TooltipProvider>
      <div className="rounded-lg bg-[var(--menu-background)] p-4 text-foreground">
        <div className="mb-2 text-center font-medium">
          {hovered ? `${hovered.rows} × ${hovered.cols}` : 'Наведите, чтобы выбрать'}
        </div>
        <div
          className="grid gap-px"
          style={{
            gridTemplateColumns: `repeat(${maxCols}, minmax(0, 1fr))`,
          }}
          onMouseLeave={() => setHovered(null)}
        >
          {Array.from({ length: maxRows }).map((_, rowIndex) =>
            Array.from({ length: maxCols }).map((_, colIndex) => {
              const isHovered =
                hovered != null && rowIndex < hovered.rows && colIndex < hovered.cols
              const isSelected =
                selected != null && rowIndex < selected.rows && colIndex < selected.cols

              return (
                <Tooltip key={`${rowIndex}-${colIndex}`}>
                  <TooltipTrigger asChild>
                    <div
                      className={`h-8 w-8 cursor-pointer border transition-colors dark:border-input ${
                        isSelected || isHovered ? 'bg-primary' : 'bg-input'
                      }`}
                      onMouseEnter={() =>
                        setHovered({ rows: rowIndex + 1, cols: colIndex + 1 })
                      }
                      onClick={() => {
                        const size = { rows: rowIndex + 1, cols: colIndex + 1 }
                        setSelected(size)
                        onSelect(size)
                      }}
                    />
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>{`${rowIndex + 1} × ${colIndex + 1}`}</p>
                  </TooltipContent>
                </Tooltip>
              )
            }),
          )}
        </div>
      </div>
    </TooltipProvider>
  )
}

export default GridSizeSelector
