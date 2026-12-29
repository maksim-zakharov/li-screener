import { useEffect, useMemo, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Settings } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { AlorTokenSetupGuide } from '@/components/AlorTokenSetupGuide'
import { ScalpTwapCanvas } from '@/pages/ScalpPage/ScalpTwapCanvas'
import { ScalpTwapColumnsDialog } from '@/pages/ScalpPage/ScalpTwapColumnsDialog'
import { ScalpWidgetHeader } from '@/pages/ScalpPage/ScalpWidgetHeader'
import { useScalpTwapColumns } from '@/pages/ScalpPage/use-scalp-twap-columns'
import { useScalpTwapTape } from '@/pages/ScalpPage/use-scalp-twap-tape'
import { hasTauriWindowIpc } from '@/tauri/scalp-twap-overlay-window'
import { persistTauriWindowLayout } from '@/tauri/tauri-window-layout'

/**
 * Закрывает overlay-окно TWAP.
 */
function closeScalpTwapOverlayWindow(): void {
  if (hasTauriWindowIpc()) {
    try {
      void getCurrentWindow()
        .close()
        .catch(() => undefined)
      return
    } catch {
      // fallback ниже
    }
  }
  window.close()
}

/**
 * Тащит overlay-окно за шапку виджета.
 */
function startScalpTwapOverlayDrag(event: ReactPointerEvent<HTMLElement>): void {
  if (event.button !== 0) return
  if ((event.target as HTMLElement).closest('button')) return
  if (!hasTauriWindowIpc()) return
  try {
    void getCurrentWindow()
      .startDragging()
      .catch(() => undefined)
  } catch {
    // без IPC окно не таскается
  }
}

/**
 * Отдельное окно списка TWAP: без шапки сайта, как виджет на странице.
 */
export function ScalpTwapOverlayPage() {
  const [params] = useSearchParams()
  const symbol = useMemo(() => params.get('symbol')?.trim() ?? '', [params])

  if (!symbol) {
    return (
      <div className="flex h-svh flex-col overflow-hidden border border-border bg-card text-foreground">
        <ScalpWidgetHeader
          symbol="TWAP"
          closeLabel="Закрыть TWAP"
          onRemove={closeScalpTwapOverlayWindow}
          className="cursor-move bg-muted/70"
          onPointerDown={startScalpTwapOverlayDrag}
        />
        <p className="p-3 text-sm text-muted-foreground">Не указан инструмент</p>
      </div>
    )
  }

  return <ScalpTwapOverlayBody symbol={symbol} />
}

interface ScalpTwapOverlayBodyProps {
  /** Тикер */
  symbol: string
}

/**
 * Тело overlay: компактная шапка виджета и canvas TWAP.
 */
function ScalpTwapOverlayBody({ symbol }: ScalpTwapOverlayBodyProps) {
  const { groups, tokenMissing, emptyText } = useScalpTwapTape(symbol)
  const { columns, setColumns } = useScalpTwapColumns()
  const [columnsOpen, setColumnsOpen] = useState(false)

  useEffect(() => {
    void persistTauriWindowLayout()
  }, [])

  return (
    <div className="flex h-svh flex-col overflow-hidden border border-border bg-card text-foreground">
      <ScalpWidgetHeader
        symbol={symbol}
        closeLabel={`Закрыть TWAP ${symbol}`}
        onRemove={closeScalpTwapOverlayWindow}
        className="cursor-move bg-muted/70"
        onPointerDown={startScalpTwapOverlayDrag}
        extraAction={{
          label: `Настроить колонки TWAP ${symbol}`,
          onClick: () => setColumnsOpen(true),
          icon: <Settings className="size-3" />,
        }}
      />
      <div className="relative min-h-0 flex-1">
        {tokenMissing ? (
          <div className="h-full overflow-auto p-3">
            <p className="mb-2 text-sm text-foreground">Нужен Alor refresh token</p>
            <AlorTokenSetupGuide />
          </div>
        ) : (
          <ScalpTwapCanvas symbol={symbol} groups={groups} emptyText={emptyText} />
        )}
      </div>
      <ScalpTwapColumnsDialog
        open={columnsOpen}
        onOpenChange={setColumnsOpen}
        values={columns}
        onSave={setColumns}
      />
    </div>
  )
}
