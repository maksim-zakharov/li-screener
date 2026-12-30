import { useMemo, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { Button } from '@max89701/react-bybit-uikit/button'
import { cn } from '@/lib/utils'
import { OiScreenerCard } from '@/pages/OiScreenerPage/OiScreenerCard'
import {
  OI_SCREENER_DEFAULT_SLOTS,
  type OiScreenerPeriodDays,
} from '@/pages/OiScreenerPage/oi-screener-config'
import { useOiScreenerHistory } from '@/pages/OiScreenerPage/useOiScreenerHistory'

const PERIODS: readonly OiScreenerPeriodDays[] = [1, 2, 3]

/**
 * Открытый интерес: сетка карточек FUTOI (Доллар/Юань × Юр/Физ × Покупки/Продажи).
 */
export function OiScreenerPage() {
  const [periodDays, setPeriodDays] = useState<OiScreenerPeriodDays>(3)
  const { si, cny, loading, error, tokenMissing, reload } = useOiScreenerHistory()

  const nowLabel = useMemo(() => {
    return new Intl.DateTimeFormat('ru-RU', {
      timeZone: 'Europe/Moscow',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date())
  }, [si, cny])

  return (
    <div className="flex h-[calc(100vh-var(--app-chrome-offset,3.5rem))] min-h-0 flex-col gap-2 px-3 pt-3 pb-3">
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <div className="min-w-0">
          <div className="text-base font-semibold text-foreground">Открытый Интерес</div>
          <div className="text-xs text-muted-foreground">Валютные фьючерсы · MOEX FUTOI</div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Период</span>
          <div className="flex items-center gap-0.5 rounded-md border border-border/70 bg-card p-0.5">
            {PERIODS.map((days) => {
              const active = days === periodDays
              return (
                <button
                  key={days}
                  type="button"
                  className={cn(
                    'h-7 min-w-9 rounded-sm px-2 text-xs font-medium transition-colors',
                    active
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                  aria-pressed={active}
                  onClick={() => setPeriodDays(days)}
                >
                  {days}д
                </button>
              )
            })}
          </div>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <span className="text-[11px] tabular-nums text-muted-foreground">{nowLabel} МСК</span>
          <Button
            type="button"
            size="icon-sm"
            variant="secondary"
            aria-label="Обновить"
            title="Обновить"
            onClick={reload}
          >
            <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
          </Button>
        </div>
      </div>

      {tokenMissing ? (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
          Нужен токен AlgoPack (ОИ) — откройте «Настройки» в шапке и вставьте Bearer-токен.
        </div>
      ) : null}
      {error ? (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      <div
        className="grid min-h-0 flex-1 gap-px overflow-auto"
        style={{
          gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
          gridAutoRows: 'minmax(260px, 1fr)',
        }}
      >
        {OI_SCREENER_DEFAULT_SLOTS.map((slot) => (
          <OiScreenerCard
            key={slot.id}
            slot={slot}
            history={slot.asset === 'SI' ? si : cny}
            periodDays={periodDays}
            loading={loading}
          />
        ))}
      </div>
    </div>
  )
}
