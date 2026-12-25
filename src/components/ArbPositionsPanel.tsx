import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { cn } from '@/lib/utils'
import type { ArbPair } from '@/arbitrages/arb-pairs'
import { formatArbNumber, type ArbQuoteRow } from '@/arbitrages/arb-quote'
import {
  setArbBrokerChartPositions,
  subscribeArbBrokerBracketEdits,
  type ArbBrokerChartPosition,
} from '@/arbitrages/arb-broker-positions.store'
import {
  calcPositionLivePnl,
  formatPositionLots,
  formatPositionSide,
  loadArbPositions,
  normalizeArbExitPrice,
  resolvePositionAvgSpread,
  resolvePositionSide,
  saveArbPositions,
  type ArbPosition,
  type ArbPositionPnl,
  type ArbPositionSide,
} from '@/arbitrages/arb-positions'
import {
  calcSpreadPointValueRub,
  resolveArbSpreadPnlDivisor,
} from '@/arbitrages/moex-iss-margin'
import {
  calcArbPositionExpectedFundingRub,
  isMoexSwaprateFundingTicker,
} from '@/arbitrages/moex-rubf-funding'
import { useLegFunding } from '@/arbitrages/useLegFunding'
import { useLegMargins } from '@/arbitrages/useLegMargins'
import { AddArbPositionDialog } from '@/components/AddArbPositionDialog'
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
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@max89701/react-bybit-uikit/table'
import { useIsMobile } from '@/useIsMobile'

/** Строка позиции для таблицы / мобильных карточек. */
interface ArbPositionRowView {
  /** Позиция */
  pos: ArbPosition
  /** Направление */
  side: ArbPositionSide
  /** Средняя спреда */
  avgSpread: number
  /** Live last */
  current: number | null
  /** Live PnL */
  pnl: ArbPositionPnl | null
  /** Фандинг ₽ */
  funding: number | null
  /** TP */
  takeProfit: number | null
  /** SL */
  stopLoss: number | null
  /** PnL на TP */
  tpPnl: ArbPositionPnl | null
  /** PnL на SL */
  slPnl: ArbPositionPnl | null
}

interface ArbPositionsPanelProps {
  /** Текущий спред на графике — дефолт в модалке */
  selectedTicker: string
  /** Доступные спреды для «Добавить позицию» (включая FXPRO) */
  pairs: readonly ArbPair[]
  /** Live-котировки спредов (тот же store, что список слева) */
  quotes: Readonly<Record<string, ArbQuoteRow>>
  /** Выбор спреда в вотчлисте и на графике */
  onSelectTicker?: (ticker: string) => void
  /** Доп. класс */
  className?: string
}

/**
 * Позиции: десктоп — таблица; мобилка — карточки (лейбл+значение, 3 колонки).
 * Клик по спреду — выбор на графике; «Изменить» — диалог; «Закрыть» — подтверждение.
 */
export function ArbPositionsPanel({
  selectedTicker,
  pairs,
  quotes,
  onSelectTicker,
  className,
}: ArbPositionsPanelProps) {
  const isMobile = useIsMobile()
  const [positions, setPositions] = useState<ArbPosition[]>(() => loadArbPositions())
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingPosition, setEditingPosition] = useState<ArbPosition | null>(null)
  const [closingPosition, setClosingPosition] = useState<ArbPosition | null>(null)

  useEffect(() => {
    saveArbPositions(positions)
  }, [positions])

  useEffect(() => {
    return () => {
      setArbBrokerChartPositions([])
    }
  }, [])

  /** Drag TP/SL на графике → те же поля в позе / таблице / localStorage. */
  useEffect(() => {
    return subscribeArbBrokerBracketEdits((positionId, patch) => {
      /** sync: иначе тик quotes перезапишет broker-снимок без TP/SL. */
      flushSync(() => {
        setPositions((prev) => {
          const index = prev.findIndex((row) => row.id === positionId)
          if (index < 0) {
            return prev
          }
          const current = prev[index]!
          const nextRow: ArbPosition = { ...current }
          if ('takeProfit' in patch) {
            nextRow.takeProfit = normalizeArbExitPrice(patch.takeProfit)
          }
          if ('stopLoss' in patch) {
            nextRow.stopLoss = normalizeArbExitPrice(patch.stopLoss)
          }
          const next = [...prev]
          next[index] = nextRow
          return next
        })
      })
    })
  }, [])

  const marginCodes = useMemo(() => {
    const codes = new Set<string>()
    for (const pos of positions) {
      const last = pos.legs[pos.legs.length - 1]
      if (last) {
        codes.add(last.code)
      }
    }
    return [...codes]
  }, [positions])

  const fundingCodes = useMemo(() => {
    const codes = new Set<string>()
    for (const pos of positions) {
      for (const leg of pos.legs) {
        if (isMoexSwaprateFundingTicker(leg.code)) {
          codes.add(leg.code)
        }
      }
    }
    return [...codes]
  }, [positions])

  const { volumeByCode } = useLegMargins(marginCodes)
  const { fundingPerLotByCode, loading: fundingLoading } = useLegFunding(fundingCodes)

  const onDialogOpenChange = useCallback((open: boolean) => {
    setDialogOpen(open)
    if (!open) {
      setEditingPosition(null)
    }
  }, [])

  const onOpenCreate = useCallback(() => {
    setEditingPosition(null)
    setDialogOpen(true)
  }, [])

  const onOpenEdit = useCallback((position: ArbPosition) => {
    setEditingPosition(position)
    setDialogOpen(true)
  }, [])

  const onSelectSpread = useCallback(
    (ticker: string) => {
      onSelectTicker?.(ticker)
    },
    [onSelectTicker],
  )

  const onSave = useCallback((position: ArbPosition) => {
    setPositions((prev) => {
      const index = prev.findIndex((row) => row.id === position.id)
      if (index >= 0) {
        const next = [...prev]
        next[index] = position
        return next
      }
      return [position, ...prev]
    })
  }, [])

  const onConfirmClose = useCallback(() => {
    if (!closingPosition) {
      return
    }
    const id = closingPosition.id
    setClosingPosition(null)
    setPositions((prev) => prev.filter((row) => row.id !== id))
  }, [closingPosition])

  const rows: ArbPositionRowView[] = positions.map((pos) => {
    const side = resolvePositionSide(pos)
    const avgSpread = resolvePositionAvgSpread(pos) ?? pos.avgSpread
    const current = quotes[pos.ticker]?.last ?? null
    const refLeg = pos.legs[pos.legs.length - 1]
    const refVolume = refLeg ? (volumeByCode[refLeg.code] ?? null) : null
    const refLots = refLeg?.qty ?? 0
    const markSpread = current ?? avgSpread
    const pnlDivisor = resolveArbSpreadPnlDivisor(pos.ticker, markSpread)
    const pnl = calcPositionLivePnl(
      avgSpread,
      current,
      refVolume,
      refLots,
      side,
      pnlDivisor,
      markSpread,
    )
    const funding = calcArbPositionExpectedFundingRub(
      pos.legs,
      side,
      fundingPerLotByCode,
    )
    const takeProfit = normalizeOptionalPrice(pos.takeProfit)
    const stopLoss = normalizeOptionalPrice(pos.stopLoss)
    const tpPnl =
      takeProfit != null
        ? calcPositionLivePnl(
            avgSpread,
            takeProfit,
            refVolume,
            refLots,
            side,
            pnlDivisor,
            markSpread,
          )
        : null
    const slPnl =
      stopLoss != null
        ? calcPositionLivePnl(
            avgSpread,
            stopLoss,
            refVolume,
            refLots,
            side,
            pnlDivisor,
            markSpread,
          )
        : null
    return { pos, side, avgSpread, current, pnl, funding, takeProfit, stopLoss, tpPnl, slPnl }
  })

  useEffect(() => {
    const chartPositions: ArbBrokerChartPosition[] = positions.map((pos) => {
      const side = resolvePositionSide(pos)
      const avgSpread = resolvePositionAvgSpread(pos) ?? pos.avgSpread
      const current = quotes[pos.ticker]?.last ?? null
      const refLeg = pos.legs[pos.legs.length - 1]
      const refVolume = refLeg ? (volumeByCode[refLeg.code] ?? null) : null
      const refLots = refLeg?.qty ?? 0
      const markSpread = current ?? avgSpread
      const pnlDivisor = resolveArbSpreadPnlDivisor(pos.ticker, markSpread)
      const pnl = calcPositionLivePnl(
        avgSpread,
        current,
        refVolume,
        refLots,
        side,
        pnlDivisor,
        markSpread,
      )
      const qty = pos.legs[0]?.qty ?? 1
      const takeProfit = normalizeOptionalPrice(pos.takeProfit)
      const stopLoss = normalizeOptionalPrice(pos.stopLoss)
      const pointValueRub = calcSpreadPointValueRub(refVolume, refLots, markSpread, pnlDivisor)
      return {
        id: pos.id,
        symbol: pos.ticker,
        qty: qty > 0 ? qty : 1,
        avgPrice: avgSpread,
        side,
        ...(pnl?.kind === 'rub' ? { pl: pnl.value } : {}),
        ...(pointValueRub != null ? { pointValueRub } : {}),
        ...(takeProfit != null ? { takeProfit } : {}),
        ...(stopLoss != null ? { stopLoss } : {}),
      }
    })
    setArbBrokerChartPositions(chartPositions)
  }, [positions, quotes, volumeByCode])

  const rubPnls = rows.map((row) => (row.pnl?.kind === 'rub' ? row.pnl.value : null))
  const hasRubTotal = rubPnls.some((value) => value != null)
  const totalRub = rubPnls.reduce<number>((sum, value) => sum + (value ?? 0), 0)
  const fundingValues = rows.map((row) => row.funding)
  const hasFundingTotal = fundingValues.some((value) => value != null)
  const totalFunding = fundingValues.reduce<number>((sum, value) => sum + (value ?? 0), 0)

  const desktopHeaderActions = (
    <div className="flex items-center justify-between gap-2">
      <span className="text-sm font-medium">Позиции</span>
      <Button type="button" variant="outline" size="sm" onClick={onOpenCreate}>
        Добавить позицию
      </Button>
    </div>
  )

  const dialogs = (
    <>
      <AddArbPositionDialog
        open={dialogOpen}
        onOpenChange={onDialogOpenChange}
        defaultTicker={selectedTicker}
        editingPosition={editingPosition}
        pairs={pairs}
        onSave={onSave}
      />

      <Dialog
        open={closingPosition != null}
        onOpenChange={(open) => {
          if (!open) {
            setClosingPosition(null)
          }
        }}
      >
        <DialogContent className="sm:max-w-md" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>Закрыть позицию?</DialogTitle>
            <DialogDescription>
              Позиция по спреду{' '}
              <span className="font-medium text-foreground">
                {closingPosition?.ticker ?? '—'}
              </span>{' '}
              будет удалена из списка. Это действие нельзя отменить.
            </DialogDescription>
          </DialogHeader>
          <DialogBody />
          <DialogFooter className="px-5 pb-5">
            <Button type="button" variant="secondary" onClick={() => setClosingPosition(null)}>
              Отмена
            </Button>
            <Button type="button" variant="destructive" onClick={onConfirmClose}>
              Закрыть позицию
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )

  if (isMobile) {
    return (
      <section className={cn('flex min-h-0 flex-1 flex-col overflow-hidden', className)}>
        <div className="shrink-0 rounded-none bg-card px-3 py-2">
          <span className="text-sm font-medium">Позиции</span>
        </div>
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pt-1">
          {rows.length === 0 ? (
            <div className="px-3 py-8 text-center text-[12px] text-muted-foreground">Нет позиций</div>
          ) : (
            rows.map((row) => (
              <ArbPositionMobileCard
                key={row.pos.id}
                row={row}
                selected={row.pos.ticker === selectedTicker}
                fundingLoading={fundingLoading}
                onSelect={() => onSelectSpread(row.pos.ticker)}
                onEdit={() => onOpenEdit(row.pos)}
                onClose={() => setClosingPosition(row.pos)}
              />
            ))
          )}
          <div className="px-3 pt-1 pb-2">
            <Button type="button" variant="default" size="lg" className="w-full" onClick={onOpenCreate}>
              Добавить позицию
            </Button>
          </div>
        </div>
        {rows.length > 0 ? (
          <div className="grid shrink-0 grid-cols-3 gap-2 border-t border-[rgba(166,189,213,0.15)] px-3 py-2">
            <MobileMetric label="Позиций" value={String(rows.length)} />
            <MobileMetric
              label="Фандинг"
              value={hasFundingTotal ? formatFundingRub(totalFunding) : '—'}
              valueClassName={toneClass(hasFundingTotal ? totalFunding : null)}
            />
            <MobileMetric
              label="PnL"
              value={hasRubTotal ? formatPnlRub(totalRub) : '—'}
              valueClassName={toneClass(hasRubTotal ? totalRub : null)}
            />
          </div>
        ) : null}
        {dialogs}
      </section>
    )
  }

  return (
    <section className={cn('flex min-h-0 shrink-0 flex-col overflow-hidden', className)}>
      <Table className="rounded-none" wrapperClassName="min-h-0 flex-1 overflow-auto">
        <TableHeader>
          <TableRow>
            <TableHead className="w-[200px] text-left" colSpan={COLUMN_COUNT}>
              {desktopHeaderActions}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableHeader>
          <TableRow>
            <TableHead className="w-[200px]">Спред</TableHead>
            <TableHead className="text-right">Напр.</TableHead>
            <TableHead className="text-right">Средняя</TableHead>
            <TableHead className="text-right">Текущая</TableHead>
            <TableHead className="text-right">Лотность</TableHead>
            <TableHead
              className="text-right"
              title="Индикативный фандинг *RUBF на объём позиции (нетто по ногам)"
            >
              Фандинг
            </TableHead>
            <TableHead className="text-right">PnL</TableHead>
            <TableHead className="text-right">TP</TableHead>
            <TableHead className="text-right">SL</TableHead>
            <TableHead className="text-right">Действия</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {positions.length === 0 ? (
            <TableRow>
              <TableCell colSpan={COLUMN_COUNT} className="text-center text-[11px] text-foreground">
                Нет позиций
              </TableCell>
            </TableRow>
          ) : (
            rows.map((row) => {
              const {
                pos,
                side,
                avgSpread,
                current,
                pnl,
                funding,
                takeProfit,
                stopLoss,
                tpPnl,
                slPnl,
              } = row
              const dirClass = toneClass(pnl?.value ?? null)
              const currentClass =
                current == null || avgSpread === current
                  ? ''
                  : current > avgSpread
                    ? 'profitCell'
                    : 'lossCell'
              const sideClass = side === 'buy' ? 'profitCell' : 'lossCell'
              const fundingClass = toneClass(funding)
              const isSelected = pos.ticker === selectedTicker

              return (
                <TableRow
                  key={pos.id}
                  className={cn('cursor-pointer', isSelected && 'bg-muted/40')}
                  onClick={() => onSelectSpread(pos.ticker)}
                >
                  <TableCell className="pl-1.5">
                    <span className="max-w-[220px] truncate font-medium" title={pos.ticker}>
                      {pos.ticker}
                    </span>
                  </TableCell>
                  <TableCell className={cn('text-right tabular-nums', sideClass)}>
                    {formatPositionSide(side)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatArbNumber(avgSpread, 3)}
                  </TableCell>
                  <TableCell className={cn('text-right tabular-nums', currentClass)}>
                    {formatArbNumber(current, 3)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatPositionLots(pos.legs)}
                  </TableCell>
                  <TableCell
                    className={cn('text-right tabular-nums', fundingClass)}
                    title="Фандинг *RUBF на лотность позиции"
                  >
                    {fundingLoading && funding == null ? '…' : formatFundingRub(funding)}
                  </TableCell>
                  <TableCell className={cn('text-right tabular-nums', dirClass)}>
                    {formatLivePnl(pnl)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {renderExitLevelCell(takeProfit, tpPnl, 'tp')}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {renderExitLevelCell(stopLoss, slPnl, 'sl')}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        className="h-6 text-[10px]"
                        onClick={(event) => {
                          event.stopPropagation()
                          onOpenEdit(pos)
                        }}
                      >
                        Изменить
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        className="h-6 text-[10px]"
                        onClick={(event) => {
                          event.stopPropagation()
                          setClosingPosition(pos)
                        }}
                      >
                        Закрыть
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              )
            })
          )}
        </TableBody>
        {positions.length > 0 ? (
          <TableFooter>
            <TableRow>
              <TableCell colSpan={5} className="text-right font-medium">
                Итого
              </TableCell>
              <TableCell
                className={cn(
                  'text-right font-medium tabular-nums',
                  toneClass(hasFundingTotal ? totalFunding : null),
                )}
              >
                {hasFundingTotal ? formatFundingRub(totalFunding) : '—'}
              </TableCell>
              <TableCell
                className={cn(
                  'text-right font-medium tabular-nums',
                  toneClass(hasRubTotal ? totalRub : null),
                )}
              >
                {hasRubTotal ? formatPnlRub(totalRub) : '—'}
              </TableCell>
              <TableCell colSpan={3} />
            </TableRow>
          </TableFooter>
        ) : null}
      </Table>
      {dialogs}
    </section>
  )
}

interface ArbPositionMobileCardProps {
  /** Данные строки */
  row: ArbPositionRowView
  /** Выбрана на графике */
  selected: boolean
  /** Грузится фандинг */
  fundingLoading: boolean
  /** Клик по карточке */
  onSelect: () => void
  /** Редактировать */
  onEdit: () => void
  /** Закрыть */
  onClose: () => void
}

/** Мобильная карточка позиции: сетка 3× лейбл+значение. */
function ArbPositionMobileCard({
  row,
  selected,
  fundingLoading,
  onSelect,
  onEdit,
  onClose,
}: ArbPositionMobileCardProps) {
  const {
    pos,
    side,
    avgSpread,
    current,
    pnl,
    funding,
    takeProfit,
    stopLoss,
    tpPnl,
    slPnl,
  } = row
  const currentClass =
    current == null || avgSpread === current
      ? undefined
      : current > avgSpread
        ? 'profitCell'
        : 'lossCell'
  const sideClass = side === 'buy' ? 'profitCell' : 'lossCell'

  return (
    <article
      role="button"
      tabIndex={0}
      className={cn(
        'cursor-pointer rounded-none bg-card px-3 py-3',
        selected && 'bg-accent/40',
      )}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onSelect()
        }
      }}
    >
      <div className="mb-2 truncate text-[13px] font-semibold text-foreground" title={pos.ticker}>
        {pos.ticker}
      </div>
      <div className="grid grid-cols-3 gap-x-2 gap-y-2.5">
        <MobileMetric
          label="Напр."
          value={formatPositionSide(side)}
          valueClassName={sideClass}
        />
        <MobileMetric label="Средняя" value={formatArbNumber(avgSpread, 3)} />
        <MobileMetric
          label="Текущая"
          value={formatArbNumber(current, 3)}
          valueClassName={currentClass}
        />
        <MobileMetric label="Лотность" value={formatPositionLots(pos.legs)} />
        <MobileMetric
          label="Фандинг"
          value={fundingLoading && funding == null ? '…' : formatFundingRub(funding)}
          valueClassName={toneClass(funding)}
        />
        <MobileMetric
          label="PnL"
          value={formatLivePnl(pnl)}
          valueClassName={toneClass(pnl?.value ?? null)}
        />
        <MobileMetric label="TP" value={renderExitLevelCell(takeProfit, tpPnl, 'tp', 'start')} />
        <MobileMetric label="SL" value={renderExitLevelCell(stopLoss, slPnl, 'sl', 'start')} />
      </div>
      <div className="mt-3 flex flex-col gap-2">
        <Button
          type="button"
          variant="secondary"
          size="lg"
          className="w-full"
          onClick={(event) => {
            event.stopPropagation()
            onEdit()
          }}
        >
          Изменить
        </Button>
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="w-full"
          onClick={(event) => {
            event.stopPropagation()
            onClose()
          }}
        >
          Закрыть
        </Button>
      </div>
    </article>
  )
}

interface MobileMetricProps {
  /** Подпись */
  label: string
  /** Значение */
  value: ReactNode
  /** Класс значения */
  valueClassName?: string
}

/** Ячейка карточки: лейбл сверху, значение снизу (оба слева). */
function MobileMetric({
  label,
  value,
  valueClassName,
}: MobileMetricProps) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={cn('mt-0.5 text-left text-[12px] tabular-nums text-foreground', valueClassName)}>
        {value}
      </div>
    </div>
  )
}

/** profit/loss класс по знаку числа. */
function toneClass(value: number | null | undefined): string {
  if (value == null || value === 0 || !Number.isFinite(value)) {
    return ''
  }
  return value > 0 ? 'profitCell' : 'lossCell'
}

const COLUMN_COUNT = 10

function formatLivePnl(pnl: ArbPositionPnl | null): string {
  if (pnl == null) {
    return '—'
  }
  if (pnl.kind === 'rub') {
    return formatPnlRub(pnl.value)
  }
  const sign = pnl.value > 0 ? '+' : ''
  return `${sign}${formatArbNumber(pnl.value, 3)}`
}

function formatPnlRub(value: number): string {
  if (!Number.isFinite(value)) {
    return '—'
  }
  const rounded = Math.round(value)
  const sign = rounded > 0 ? '+' : ''
  return `${sign}${rounded.toLocaleString('ru-RU')} ₽`
}

/** Фандинг с копейками; «+» = к получению. */
function formatFundingRub(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) {
    return '—'
  }
  const sign = value > 0 ? '+' : ''
  return `${sign}${value.toLocaleString('ru-RU', {
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  })} ₽`
}

/** Положительная цена уровня или null. */
function normalizeOptionalPrice(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value) || value <= 0) {
    return null
  }
  return value
}

/** Ячейка TP/SL: цена + ожидаемый PnL (как в /trading-diary). */
function renderExitLevelCell(
  price: number | null,
  expectedPnl: ArbPositionPnl | null,
  kind: 'tp' | 'sl',
  align: 'start' | 'end' = 'end',
) {
  if (price == null) {
    return '—'
  }
  const priceClass = kind === 'tp' ? 'text-amber-500' : 'text-red-400'
  const pnlDir =
    expectedPnl == null || expectedPnl.value === 0 ? 0 : expectedPnl.value > 0 ? 1 : -1
  const pnlClass = pnlDir > 0 ? 'profitCell' : pnlDir < 0 ? 'lossCell' : ''
  return (
    <div
      className={cn(
        'flex flex-col gap-0.5',
        align === 'end' ? 'items-end' : 'items-start',
      )}
    >
      <span className={priceClass}>{formatArbNumber(price, 3)}</span>
      {expectedPnl != null ? (
        <span className={cn('text-[10px]', pnlClass)}>{formatLivePnl(expectedPnl)}</span>
      ) : null}
    </div>
  )
}
