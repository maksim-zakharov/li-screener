import { useCallback, useEffect, useState } from 'react'
import {
  collectHubDiagnostics,
  type HubDiagCard,
  type HubDiagLevel,
  type HubDiagnosticsSnapshot,
} from '@/api/hub-diagnostics'
import { Button } from '@max89701/react-bybit-uikit/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Spinner } from '@max89701/react-bybit-uikit/spinner'
import { cn } from '@/lib/utils'

interface HubDiagnosticsDialogProps {
  /** Открыта ли модалка */
  open: boolean
  /** Смена open */
  onOpenChange: (open: boolean) => void
}

const LEVEL_LABEL: Record<HubDiagLevel, string> = {
  ok: 'ок',
  warn: 'внимание',
  error: 'ошибка',
  pending: 'запуск',
}

function levelClassName(level: HubDiagLevel): string {
  if (level === 'ok') {
    return 'text-emerald-400'
  }
  if (level === 'warn') {
    return 'text-amber-300'
  }
  if (level === 'pending') {
    return 'text-muted-foreground'
  }
  return 'text-red-400'
}

function HubCard({ card }: { card: HubDiagCard }) {
  return (
    <div className="rounded-md border border-[rgba(166,189,213,0.2)] bg-[rgba(255,255,255,0.02)] px-3 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="text-sm font-medium text-foreground">{card.title}</div>
        <div className={cn('shrink-0 text-xs font-medium uppercase', levelClassName(card.level))}>
          {LEVEL_LABEL[card.level]}
        </div>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{card.summary}</p>
      {card.details.length > 0 ? (
        <ul className="mt-2 space-y-0.5">
          {card.details.map((line) => (
            <li key={line} className="break-all font-mono text-[11px] text-muted-foreground">
              {line}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

/**
 * Диагностика локальных хабов и подключений Tauri.
 */
export function HubDiagnosticsDialog({ open, onOpenChange }: HubDiagnosticsDialogProps) {
  const [snapshot, setSnapshot] = useState<HubDiagnosticsSnapshot | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const refresh = useCallback(async () => {
    setBusy(true)
    setError(null)
    setCopied(false)
    try {
      let next = await collectHubDiagnostics()
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const pending = next.cards.some((card) => card.level === 'pending')
        if (!pending) {
          break
        }
        await new Promise((resolve) => window.setTimeout(resolve, 300))
        next = await collectHubDiagnostics()
      }
      setSnapshot(next)
    } catch (err) {
      setSnapshot(null)
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    if (open) {
      void refresh()
    }
  }, [open, refresh])

  const handleCopy = async () => {
    if (!snapshot) {
      return
    }
    try {
      await navigator.clipboard.writeText(snapshot.report)
      setCopied(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const cards = snapshot?.cards ?? []

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Диагностика подключений</DialogTitle>
          <DialogDescription>
            Хабы Tauri, FXPRO, BybitFX и доступ WebView к localhost. Токены в отчёт не попадают.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="flex max-h-[70vh] flex-col gap-3 overflow-y-auto">
          {busy && !snapshot ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner />
              Проверяю хабы…
            </div>
          ) : null}
          {error ? <p className="text-xs text-red-400">{error}</p> : null}
          {cards.map((card) => (
            <HubCard key={card.id} card={card} />
          ))}
        </DialogBody>
        <DialogFooter className="px-5 pb-5">
          <Button type="button" variant="secondary" disabled={!snapshot} onClick={() => void handleCopy()}>
            {copied ? 'Скопировано' : 'Скопировать отчёт'}
          </Button>
          <Button type="button" disabled={busy} onClick={() => void refresh()}>
            {busy ? 'Проверяю…' : 'Обновить'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
