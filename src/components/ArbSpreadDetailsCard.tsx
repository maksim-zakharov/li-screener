import { useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import {
  arbPairLegCodes,
  resolveLegLots,
  roundLotQty,
  type ArbPair,
} from '@/arbitrages/arb-pairs'
import {
  calcMoexRubfFundingPaymentRub,
  isMoexSwaprateFundingTicker,
} from '@/arbitrages/moex-rubf-funding'
import { useFxproLegSwaps } from '@/arbitrages/useFxproLegSwaps'
import { useMetatraderLegSwaps } from '@/arbitrages/useMetatraderLegSwaps'
import { useVantageLegSwaps } from '@/arbitrages/useVantageLegSwaps'
import { useBybitfxLegSwaps } from '@/arbitrages/useBybitfxLegSwaps'
import { normalizeFxproTicker } from '@/api/ctrader-fxpro'
import { normalizeMetatraderTicker } from '@/api/metatrader.api'
import { normalizeVantageTicker } from '@/api/vantage.api'
import { isBybitfxChartTicker, normalizeBybitfxTicker } from '@/api/bybitfx.api'
import {
  calcSpreadMovePnlRub,
  calcSpreadPointValueRub,
  resolveArbSpreadPnlDivisor,
} from '@/arbitrages/moex-iss-margin'
import { resolveChartFairCustomOffsets } from '@/chart/chart-fair-quarterly'
import {
  calcFuturesDailyRepoRub,
  calcFuturesRepoBaseRub,
  isFuturesRepoApplicable,
  MOEX_FUTURES_REPO_ANNUAL_RATE,
  MOEX_FUTURES_REPO_MIN_MARGIN_MULTIPLE,
} from '@/arbitrages/moex-futures-repo'
import { calcExternalLegMarginRub } from '@/arbitrages/arb-external-leg-volume'
import { isExternalArbLegCode } from '@/arbitrages/arb-leg-catalog'
import {
  calcPropMoexGoRub,
  resolvePropMarginCoefficient,
} from '@/arbitrages/prop-margin-coefficient'
import { resolveLegFundingHistorySpec } from '@/arbitrages/leg-funding-history'
import { useCexLegMeta } from '@/arbitrages/useCexLegMeta'
import { useLegFunding } from '@/arbitrages/useLegFunding'
import { useFairQuarterlyInfo } from '@/arbitrages/useFairQuarterlyInfo'
import { useLegMargins } from '@/arbitrages/useLegMargins'
import { useMetalTripleLots } from '@/arbitrages/useMetalTripleLots'
import { ArbLegFundingChart } from '@/components/ArbLegFundingChart'
import { Input } from '@max89701/react-bybit-uikit/input'
import { Tabs, TabsContent } from '@max89701/react-bybit-uikit/tabs'
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@max89701/react-bybit-uikit/table'
import { UnderlineTabsList, UnderlineTabsTrigger } from '@max89701/react-bybit-uikit/underline-tabs'

/** Вкладка info-карточки. */
type DetailsTab = 'calculator' | 'funding' | 'info'

/** Смещение стоп/тейк по умолчанию, % от текущего спреда. */
const DEFAULT_STOP_TAKE_PCT = 0.1

/** localStorage: депозит для расчёта РЕПО фьючерсов. */
const DEPOSIT_STORAGE_KEY = 'li-screener.arb-deposit'

interface ArbSpreadDetailsCardProps {
  /** Выбранная пара */
  pair: ArbPair
  /** Текущая цена спреда (last) */
  currentSpread?: number | null
  /** Доп. класс */
  className?: string
}

/**
 * Карточка выбранного спреда: описание, лотности, ГО, стоп/тейк и PnL.
 */
export function ArbSpreadDetailsCard({
  pair,
  currentSpread = null,
  className,
}: ArbSpreadDetailsCardProps) {
  const codes = useMemo(() => arbPairLegCodes(pair), [pair])
  const metalLots = useMetalTripleLots(pair, codes)
  const effectivePair = useMemo(
    () => ({ ...pair, lotRatios: metalLots.lotRatios, defaultBaseLots: metalLots.defaultBaseLots }),
    [pair, metalLots.lotRatios, metalLots.defaultBaseLots],
  )
  const [baseLots, setBaseLots] = useState(effectivePair.defaultBaseLots)
  const [takeInput, setTakeInput] = useState('')
  const [stopInput, setStopInput] = useState('')
  const [depositInput, setDepositInput] = useState(loadDepositInput)
  const [detailsTab, setDetailsTab] = useState<DetailsTab>('calculator')
  const seededPairId = useRef<string | null>(null)
  const {
    applicable: fairApplicable,
    info: fairInfo,
    loading: fairLoading,
    error: fairError,
  } = useFairQuarterlyInfo(pair.ticker)
  const fairCustomOffsets = resolveChartFairCustomOffsets(pair.ticker)
  const { marginByCode, volumeByCode, loading, error } = useLegMargins(codes)
  const {
    fundingPerLotByCode,
    hasRubf,
    loading: fundingLoading,
    error: fundingError,
  } = useLegFunding(codes)
  const {
    swapByCode,
    hasFxpro,
    loading: swapLoading,
    error: swapError,
  } = useFxproLegSwaps(codes)
  const {
    swapByCode: mtSwapByCode,
    hasMetatrader,
    loading: mtSwapLoading,
    error: mtSwapError,
  } = useMetatraderLegSwaps(codes)
  const {
    swapByCode: vantSwapByCode,
    hasVantage,
    loading: vantSwapLoading,
    error: vantSwapError,
  } = useVantageLegSwaps(codes)
  const {
    swapByCode: bybitfxSwapByCode,
    hasBybitfx,
    loading: bybitfxSwapLoading,
    error: bybitfxSwapError,
  } = useBybitfxLegSwaps(codes)
  const {
    legs: cexLegs,
    hasCex,
    loading: cexMetaLoading,
    error: cexMetaError,
  } = useCexLegMeta(codes)
  const cexMetaByCode = useMemo(() => {
    const map = new Map<string, (typeof cexLegs)[number]>()
    for (const leg of cexLegs) {
      map.set(leg.code, leg)
    }
    return map
  }, [cexLegs])
  const bybitfxLeverageRows = useMemo(() => {
    return codes.filter((code) => isBybitfxChartTicker(code)).map((code) => {
      const key = normalizeBybitfxTicker(code)
      const swap = bybitfxSwapByCode[key] ?? bybitfxSwapByCode[code]
      const leverage =
        swap?.leverage != null && Number.isFinite(swap.leverage) && swap.leverage > 0
          ? swap.leverage
          : null
      return { code, leverage, loading: bybitfxSwapLoading }
    })
  }, [bybitfxSwapByCode, bybitfxSwapLoading, codes])

  useEffect(() => {
    setBaseLots(effectivePair.defaultBaseLots)
    seededPairId.current = null
    setTakeInput('')
    setStopInput('')
  }, [pair.id, effectivePair.defaultBaseLots])

  useEffect(() => {
    if (currentSpread == null || !(currentSpread > 0)) {
      return
    }
    if (seededPairId.current === pair.id) {
      return
    }
    seededPairId.current = pair.id
    const offset = DEFAULT_STOP_TAKE_PCT / 100
    setTakeInput(formatLevel(currentSpread * (1 + offset)))
    setStopInput(formatLevel(currentSpread * (1 - offset)))
  }, [currentSpread, pair.id])

  const lots = useMemo(
    () => resolveLegLots(effectivePair, baseLots),
    [effectivePair, baseLots],
  )

  const rows = codes.map((code, idx) => {
    const qty = lots[idx] ?? 0
    const exchangeGo = marginByCode[code]
    const cex = cexMetaByCode.get(code)
    const isExternal = isExternalArbLegCode(code)
    const propCoef = isExternal ? 1 : resolvePropMarginCoefficient(code)
    const mult =
      isExternal && cex?.contractMultiplier != null && cex.contractMultiplier > 0
        ? cex.contractMultiplier
        : 1
    const rawVolume = volumeByCode[code]
    const volumePerLot =
      rawVolume != null && rawVolume > 0 && Number.isFinite(rawVolume)
        ? rawVolume * mult
        : null
    const volume = volumePerLot != null && qty > 0 ? volumePerLot * qty : null
    const go = isExternal
      ? calcExternalLegMarginRub(rawVolume, cex?.maxLeverage, mult)
      : calcPropMoexGoRub(exchangeGo, code)
    const margin = go != null && qty > 0 ? go * qty : null
    return {
      code,
      qty,
      go: go ?? null,
      volume,
      margin,
      isExternal,
      propCoef,
    }
  })

  /** Сумма маржи по всем ногам с ГО (MOEX + CEX в ₽). */
  const marginRows = rows.filter((row) => row.margin != null)
  const totalMargin = marginRows.reduce((sum, row) => sum + (row.margin ?? 0), 0)
  const hasAnyMargin = marginRows.length > 0
  const volumeRows = rows.filter((row) => row.volume != null)
  const totalVolume = volumeRows.reduce((sum, row) => sum + (row.volume ?? 0), 0)
  const hasAnyVolume = volumeRows.length > 0
  const waitingMargins =
    (loading || cexMetaLoading) && rows.some((row) => row.go == null) && !hasAnyMargin
  const waitingVolumes = loading && rows.some((row) => row.volume == null) && !hasAnyVolume

  /** РЕПО только по MOEX-ногам (ГО пропа = биржевое × коэф), без CEX. */
  const moexMarginTotal = rows
    .filter((row) => !row.isExternal && row.margin != null)
    .reduce((sum, row) => sum + (row.margin ?? 0), 0)
  const hasMoexMargin = moexMarginTotal > 0

  /** Депозит и суточное РЕПО площадки «Фьючерсы»: (Σ КЛ×ГО − Д) × 0,15 / 365, если ГО ≥ 5×Д. */
  const depositRub = parseDeposit(depositInput)
  const repoReady = hasMoexMargin && !waitingMargins
  const repoCharged = repoReady
    ? isFuturesRepoApplicable(moexMarginTotal, depositRub ?? 0)
    : false
  const repoBaseRub = repoReady
    ? calcFuturesRepoBaseRub(moexMarginTotal, depositRub ?? 0)
    : null
  const dailyRepoRub =
    repoBaseRub != null
      ? calcFuturesDailyRepoRub(moexMarginTotal, depositRub ?? 0)
      : null

  /** Референс для пункта спреда — последняя нога (метал / валюта). */
  const refIdx = codes.length > 0 ? codes.length - 1 : -1
  const refCode = refIdx >= 0 ? codes[refIdx] : null
  const refLots = refIdx >= 0 ? (lots[refIdx] ?? 0) : 0
  const refVolume = refCode != null ? volumeByCode[refCode] : null
  const pointValueRub = calcSpreadPointValueRub(
    refVolume,
    refLots,
    currentSpread != null && currentSpread > 0 ? currentSpread : undefined,
    resolveArbSpreadPnlDivisor(pair.ticker, currentSpread),
  )

  const takeLevel = parseLevel(takeInput)
  const stopLevel = parseLevel(stopInput)
  /** Тейк выше текущей → лонг, ниже → шорт. */
  const side =
    currentSpread != null && takeLevel != null && takeLevel !== currentSpread
      ? takeLevel > currentSpread
        ? 'long'
        : 'short'
      : null
  const takePnl = signedLevelPnl(currentSpread, takeLevel, pointValueRub, 'take')
  const stopPnl = signedLevelPnl(currentSpread, stopLevel, pointValueRub, 'stop')

  const ratioLabel = metalLots.lotRatios.map((r) => formatRatio(r)).join(' : ')
  const quotePriceLabel =
    metalLots.quoteCode != null
      ? metalLots.quotePrice != null
        ? `${metalLots.quoteCode} ${metalLots.quotePrice.toLocaleString('ru-RU', {
            maximumFractionDigits: 4,
          })}`
        : metalLots.loading
          ? `${metalLots.quoteCode} …`
          : null
      : null
  const quoteTitle = metalLots.quoteLabel ?? 'Котировка'
  const hasFundingContent =
    hasCex || hasRubf || hasFxpro || hasMetatrader || hasVantage || hasBybitfx
  const moexFundingChartCodes = useMemo(
    () =>
      codes.filter(
        (code) =>
          isMoexSwaprateFundingTicker(code) && resolveLegFundingHistorySpec(code) != null,
      ),
    [codes],
  )
  const cexFundingChartCodes = useMemo(
    () => cexLegs.map((leg) => leg.code).filter((code) => resolveLegFundingHistorySpec(code) != null),
    [cexLegs],
  )

  return (
    <div
      className={cn(
        'shrink-0 rounded-none bg-card px-3 py-3',
        className,
      )}
    >
      <div className="mb-2">
        <div className="truncate text-sm font-semibold text-foreground" title={pair.ticker}>
          {pair.ticker}
        </div>
        {pair.description ? (
          <div className="text-xs text-muted-foreground">{pair.description}</div>
        ) : null}
      </div>

      <Tabs
        value={detailsTab}
        onValueChange={(value) => setDetailsTab(value as DetailsTab)}
        className="gap-2"
      >
        <UnderlineTabsList className="w-full justify-stretch gap-0">
          <UnderlineTabsTrigger value="calculator" className="flex-1 justify-center">
            Калькулятор
          </UnderlineTabsTrigger>
          <UnderlineTabsTrigger value="funding" className="flex-1 justify-center">
            Фандинг
          </UnderlineTabsTrigger>
          <UnderlineTabsTrigger value="info" className="flex-1 justify-center">
            Инфо
          </UnderlineTabsTrigger>
        </UnderlineTabsList>

        <TabsContent value="calculator" className="mt-0 outline-none">
          <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[rgb(156,165,178)]">
            <span>
              Соотношение лотов:{' '}
              <span className="tabular-nums text-foreground">{ratioLabel}</span>
            </span>
            {quotePriceLabel ? (
              <span>
                {quoteTitle}:{' '}
                <span className="tabular-nums text-foreground">{quotePriceLabel}</span>
              </span>
            ) : null}
            <span>
              Текущий:{' '}
              <span className="tabular-nums text-foreground">
                {currentSpread != null && Number.isFinite(currentSpread)
                  ? formatLevel(currentSpread)
                  : '—'}
              </span>
            </span>
            {hasCex
              ? cexLegs.map((leg) => (
                  <span key={`cex-meta-${leg.code}`}>
                    Макс. плечо {shortCexLegLabel(leg.code)}:{' '}
                    <span className="tabular-nums text-foreground">
                      {cexMetaLoading && leg.maxLeverage == null
                        ? '…'
                        : formatCexMaxLeverage(leg.maxLeverage)}
                    </span>
                  </span>
                ))
              : null}
            {bybitfxLeverageRows.map((row) => (
              <span key={`bybitfx-lev-${row.code}`}>
                Макс. плечо {shortCexLegLabel(row.code)}:{' '}
                <span className="tabular-nums text-foreground">
                  {row.loading && row.leverage == null
                    ? '…'
                    : formatCexMaxLeverage(row.leverage)}
                </span>
              </span>
            ))}
          </div>

          <div
            className="mb-2 grid gap-2"
            style={{
              gridTemplateColumns: `repeat(${Math.max(codes.length, 1)}, minmax(0, 1fr))`,
            }}
          >
            {codes.map((code, index) => (
              <label
                key={code}
                className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground"
              >
                <span className="truncate font-medium text-foreground" title={code}>
                  {code}
                  {!isExternalArbLegCode(code) ? (
                    <span className="ml-1 font-normal text-muted-foreground">
                      ×{formatPropCoef(resolvePropMarginCoefficient(code))}
                    </span>
                  ) : null}
                </span>
                <Input
                  type="number"
                  min={0}
                  step="any"
                  value={lots[index] ?? 0}
                  onChange={(e) => {
                    const n = Number(e.target.value)
                    if (!Number.isFinite(n) || n <= 0) {
                      setBaseLots(effectivePair.defaultBaseLots)
                      return
                    }
                    setBaseLots(baseLotsFromEditedLeg(effectivePair, index, n))
                  }}
                  className="h-8 w-full text-right tabular-nums"
                  aria-label={`Объём ${code}`}
                />
              </label>
            ))}
          </div>

          <Table className="rounded-none">
            <TableHeader>
              <TableRow>
                <TableHead>Нога</TableHead>
                <TableHead className="text-right">Лоты</TableHead>
                <TableHead className="text-right">Коэф</TableHead>
                <TableHead className="text-right">ГО пропа, ₽</TableHead>
                <TableHead className="text-right">Маржа, ₽</TableHead>
                <TableHead className="text-right">Объём, ₽</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.code}>
                  <TableCell className="max-w-[140px] truncate font-medium" title={row.code}>
                    {row.code}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{row.qty}</TableCell>
                  <TableCell
                    className="text-right tabular-nums"
                    title={
                      row.isExternal
                        ? undefined
                        : `Коэффициент маржи пропа ${formatPropCoef(row.propCoef)}`
                    }
                  >
                    {row.isExternal ? '—' : `×${formatPropCoef(row.propCoef)}`}
                  </TableCell>
                  <TableCell
                    className="text-right tabular-nums text-muted-foreground"
                    title={
                      !row.isExternal && row.propCoef !== 1
                        ? `Биржевое ГО × коэф. пропа ${formatPropCoef(row.propCoef)}`
                        : undefined
                    }
                  >
                    {(loading || (row.isExternal && cexMetaLoading)) && row.go == null
                      ? '…'
                      : formatRub(row.go)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {(loading || (row.isExternal && cexMetaLoading)) && row.margin == null
                      ? '…'
                      : formatRub(row.margin)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {loading && row.volume == null ? '…' : formatRub(row.volume)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell className="font-medium">Итого</TableCell>
                <TableCell />
                <TableCell />
                <TableCell />
                <TableCell className="text-right font-medium tabular-nums">
                  {waitingMargins ? '…' : formatRub(hasAnyMargin ? totalMargin : null)}
                </TableCell>
                <TableCell className="text-right font-medium tabular-nums">
                  {waitingVolumes ? '…' : formatRub(hasAnyVolume ? totalVolume : null)}
                </TableCell>
              </TableRow>
            </TableFooter>
          </Table>
          {rows.some((row) => !row.isExternal) ? (
            <div className="mt-1 text-[11px] text-muted-foreground">
              ГО пропа = биржевое ГО × коэффициент маржи
            </div>
          ) : null}

          {hasMoexMargin ? (
            <div className="mt-3 space-y-1.5">
              <div className="text-[11px] font-medium text-foreground">
                РЕПО · фьючерсы
                <span className="ml-1 font-normal text-muted-foreground">
                  ((Σ КЛ×ГО − Д) × {Math.round(MOEX_FUTURES_REPO_ANNUAL_RATE * 100)}% / 365 ·
                  порог x{MOEX_FUTURES_REPO_MIN_MARGIN_MULTIPLE} Д)
                </span>
              </div>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="shrink-0">Депозит</span>
                <Input
                  type="number"
                  min={0}
                  step={1}
                  value={depositInput}
                  onChange={(e) => {
                    const next = e.target.value
                    setDepositInput(next)
                    persistDepositInput(next)
                  }}
                  placeholder="0"
                  className="h-8 w-36 text-right tabular-nums"
                />
                <span className="text-[11px]">₽</span>
              </label>
              <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-[rgb(156,165,178)]">
                <span>
                  База (ГО − Д):{' '}
                  <span className="tabular-nums text-foreground">
                    {waitingMargins ? '…' : formatRub(repoBaseRub)}
                  </span>
                </span>
                <span>
                  РЕПО / сутки:{' '}
                  <span className="tabular-nums font-medium text-foreground">
                    {waitingMargins ? '…' : formatRepoRub(dailyRepoRub)}
                  </span>
                </span>
              </div>
              {repoReady && !repoCharged && (depositRub ?? 0) > 0 ? (
                <div className="text-[10px] text-muted-foreground">
                  ГО &lt; x{MOEX_FUTURES_REPO_MIN_MARGIN_MULTIPLE} депозита — РЕПО не начисляется
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="mt-3 space-y-2">
            <div className="text-[11px] font-medium text-[rgb(209,212,220)]">
              Стоп / тейк
              <span className="ml-1 font-normal text-muted-foreground">
                (дефолт ±{DEFAULT_STOP_TAKE_PCT}% ·{' '}
                {side === 'long' ? 'лонг' : side === 'short' ? 'шорт' : 'сторона по тейку'})
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <LevelField label="Тейк" value={takeInput} onChange={setTakeInput} pnl={takePnl} />
              <LevelField label="Стоп" value={stopInput} onChange={setStopInput} pnl={stopPnl} />
            </div>
            <div className="text-[10px] text-muted-foreground">
              Тейк выше — лонг, ниже — шорт · |Δ| × (объём {refCode ?? 'ноги'} × лоты) / спред
            </div>
          </div>

          {error ? (
            <div className="mt-2 text-[11px] text-destructive">
              Не удалось загрузить ГО: {error}
            </div>
          ) : null}
        </TabsContent>

        <TabsContent value="funding" className="mt-0 space-y-3 outline-none">
          {!hasFundingContent ? (
            <div className="py-4 text-center text-xs text-muted-foreground">
              Нет фандинга / свопов для этой пары
            </div>
          ) : null}

          {hasCex ? (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-foreground">
                Фандинг CEX
                <span className="ml-1 font-normal text-muted-foreground">
                  (ставка · оценка $/интервал на объём)
                </span>
              </div>
              <Table className="rounded-none">
                <TableHeader>
                  <TableRow>
                    <TableHead>Нога</TableHead>
                    <TableHead className="text-right">Ставка</TableHead>
                    <TableHead className="text-right">$/лот</TableHead>
                    <TableHead className="text-right">Лонг</TableHead>
                    <TableHead className="text-right">Шорт</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows
                    .filter((row) => cexMetaByCode.has(row.code))
                    .map((row) => {
                      const meta = cexMetaByCode.get(row.code)!
                      const perLotUsd = calcCexFundingUsdPerLot(
                        meta.fundingRate,
                        meta.markPrice,
                        meta.contractMultiplier,
                      )
                      const longPay =
                        perLotUsd != null && row.qty > 0 ? -perLotUsd * row.qty : null
                      const shortPay =
                        perLotUsd != null && row.qty > 0 ? perLotUsd * row.qty : null
                      return (
                        <TableRow key={`cex-fund-${row.code}`}>
                          <TableCell
                            className="max-w-[140px] truncate font-medium"
                            title={row.code}
                          >
                            {row.code}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-muted-foreground">
                            {cexMetaLoading && meta.fundingRate == null
                              ? '…'
                              : formatCexFundingRate(
                                  meta.fundingRate,
                                  meta.fundingIntervalHours,
                                )}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-muted-foreground">
                            {cexMetaLoading && perLotUsd == null ? '…' : formatUsd(perLotUsd)}
                          </TableCell>
                          <TableCell
                            className={cn('text-right tabular-nums', fundingToneClass(longPay))}
                          >
                            {cexMetaLoading && longPay == null ? '…' : formatSignedUsd(longPay)}
                          </TableCell>
                          <TableCell
                            className={cn('text-right tabular-nums', fundingToneClass(shortPay))}
                          >
                            {cexMetaLoading && shortPay == null ? '…' : formatSignedUsd(shortPay)}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                </TableBody>
              </Table>
              {cexMetaError ? (
                <div className="text-[11px] text-destructive">
                  Не удалось загрузить CEX-фандинг: {cexMetaError}
                </div>
              ) : (
                <div className="text-[10px] text-muted-foreground">
                  + ставка: лонг платит / шорт получает · Binance / Bybit / Gate / Aster / HL
                </div>
              )}
              {cexFundingChartCodes.length > 0 ? (
                <div className="space-y-2 pt-1">
                  {cexFundingChartCodes.map((code) => (
                    <ArbLegFundingChart key={`fund-chart-${code}`} code={code} />
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {hasRubf ? (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-foreground">
                Фандинг MOEX
                <span className="ml-1 font-normal text-muted-foreground">
                  (индикативный · на объём позиции)
                </span>
              </div>
              <Table className="rounded-none">
                <TableHeader>
                  <TableRow>
                    <TableHead>Нога</TableHead>
                    <TableHead className="text-right">₽/лот</TableHead>
                    <TableHead className="text-right">Лонг</TableHead>
                    <TableHead className="text-right">Шорт</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows
                    .filter((row) => isMoexSwaprateFundingTicker(row.code))
                    .map((row) => {
                      const perLot = fundingPerLotByCode[row.code]
                      const longPay =
                        perLot != null && row.qty > 0
                          ? calcMoexRubfFundingPaymentRub(perLot, 'long', row.qty)
                          : null
                      const shortPay =
                        perLot != null && row.qty > 0
                          ? calcMoexRubfFundingPaymentRub(perLot, 'short', row.qty)
                          : null
                      return (
                        <TableRow key={`fund-${row.code}`}>
                          <TableCell
                            className="max-w-[140px] truncate font-medium"
                            title={row.code}
                          >
                            {row.code}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-muted-foreground">
                            {fundingLoading && perLot == null ? '…' : formatFundingRub(perLot)}
                          </TableCell>
                          <TableCell
                            className={cn('text-right tabular-nums', fundingToneClass(longPay))}
                          >
                            {fundingLoading && longPay == null ? '…' : formatSignedRub(longPay)}
                          </TableCell>
                          <TableCell
                            className={cn('text-right tabular-nums', fundingToneClass(shortPay))}
                          >
                            {fundingLoading && shortPay == null ? '…' : formatSignedRub(shortPay)}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                </TableBody>
              </Table>
              {fundingError ? (
                <div className="text-[11px] text-destructive">
                  Не удалось загрузить фандинг: {fundingError}
                </div>
              ) : (
                <div className="text-[10px] text-muted-foreground">
                  + ставка: лонг платит / шорт получает · USD/EUR до ~18:00 МСК часто 0
                </div>
              )}
              {moexFundingChartCodes.length > 0 ? (
                <div className="space-y-2 pt-1">
                  {moexFundingChartCodes.map((code) => (
                    <ArbLegFundingChart key={`fund-chart-${code}`} code={code} />
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {hasFxpro ? (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-foreground">
                Свопы FXPRO
                <span className="ml-1 font-normal text-muted-foreground">
                  (USD / лот / сутки · на объём)
                </span>
              </div>
              <Table className="rounded-none">
                <TableHeader>
                  <TableRow>
                    <TableHead>Нога</TableHead>
                    <TableHead className="text-right">Покупка $/лот</TableHead>
                    <TableHead className="text-right">Продажа $/лот</TableHead>
                    <TableHead className="text-right">Покупка</TableHead>
                    <TableHead className="text-right">Продажа</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows
                    .filter((row) => swapByCode[normalizeFxproTicker(row.code)] !== undefined)
                    .map((row) => {
                      const key = normalizeFxproTicker(row.code)
                      const swap = swapByCode[key]
                      const longPerLot = swap?.swapLongUsdPerLot ?? null
                      const shortPerLot = swap?.swapShortUsdPerLot ?? null
                      const longPay =
                        longPerLot != null && row.qty > 0 ? longPerLot * row.qty : null
                      const shortPay =
                        shortPerLot != null && row.qty > 0 ? shortPerLot * row.qty : null
                      return (
                        <TableRow key={`swap-${row.code}`}>
                          <TableCell
                            className="max-w-[120px] truncate font-medium"
                            title={row.code}
                          >
                            {row.code}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-muted-foreground">
                            {swapLoading && longPerLot == null ? '…' : formatUsd(longPerLot)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-muted-foreground">
                            {swapLoading && shortPerLot == null ? '…' : formatUsd(shortPerLot)}
                          </TableCell>
                          <TableCell
                            className={cn('text-right tabular-nums', fundingToneClass(longPay))}
                          >
                            {swapLoading && longPay == null ? '…' : formatSignedUsd(longPay)}
                          </TableCell>
                          <TableCell
                            className={cn('text-right tabular-nums', fundingToneClass(shortPay))}
                          >
                            {swapLoading && shortPay == null ? '…' : formatSignedUsd(shortPay)}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                </TableBody>
              </Table>
              {swapError ? (
                <div className="text-[11px] text-destructive">
                  Не удалось загрузить свопы: {swapError}
                </div>
              ) : (
                <div className="text-[10px] text-muted-foreground">
                  Знак брокера: «−» — списание, «+» — начисление · валюта USD
                </div>
              )}
            </div>
          ) : null}

          {hasMetatrader ? (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-foreground">
                Свопы MetaTrader
                <span className="ml-1 font-normal text-muted-foreground">
                  (валюта прибыли / лот / сутки · на объём)
                </span>
              </div>
              <Table className="rounded-none">
                <TableHeader>
                  <TableRow>
                    <TableHead>Нога</TableHead>
                    <TableHead className="text-right">Покупка /лот</TableHead>
                    <TableHead className="text-right">Продажа /лот</TableHead>
                    <TableHead className="text-right">Покупка</TableHead>
                    <TableHead className="text-right">Продажа</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows
                    .filter(
                      (row) => mtSwapByCode[normalizeMetatraderTicker(row.code)] !== undefined,
                    )
                    .map((row) => {
                      const key = normalizeMetatraderTicker(row.code)
                      const swap = mtSwapByCode[key]
                      const longPerLot = swap?.swapLongUsdPerLot ?? null
                      const shortPerLot = swap?.swapShortUsdPerLot ?? null
                      const longPay =
                        longPerLot != null && row.qty > 0 ? longPerLot * row.qty : null
                      const shortPay =
                        shortPerLot != null && row.qty > 0 ? shortPerLot * row.qty : null
                      const ccy = swap?.currency?.trim() || ''
                      return (
                        <TableRow key={`mt-swap-${row.code}`}>
                          <TableCell
                            className="max-w-[120px] truncate font-medium"
                            title={row.code}
                          >
                            {row.code}
                            {ccy ? (
                              <span className="ml-1 text-[10px] text-muted-foreground">{ccy}</span>
                            ) : null}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-muted-foreground">
                            {mtSwapLoading && longPerLot == null ? '…' : formatUsd(longPerLot)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-muted-foreground">
                            {mtSwapLoading && shortPerLot == null ? '…' : formatUsd(shortPerLot)}
                          </TableCell>
                          <TableCell
                            className={cn('text-right tabular-nums', fundingToneClass(longPay))}
                          >
                            {mtSwapLoading && longPay == null ? '…' : formatSignedUsd(longPay)}
                          </TableCell>
                          <TableCell
                            className={cn('text-right tabular-nums', fundingToneClass(shortPay))}
                          >
                            {mtSwapLoading && shortPay == null ? '…' : formatSignedUsd(shortPay)}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                </TableBody>
              </Table>
              {mtSwapError ? (
                <div className="text-[11px] text-destructive">
                  Не удалось загрузить свопы MT5: {mtSwapError}
                </div>
              ) : (
                <div className="text-[10px] text-muted-foreground">
                  Знак брокера: «−» — списание, «+» — начисление · из cmd 18 (points→деньги)
                </div>
              )}
            </div>
          ) : null}

          {hasVantage ? (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-foreground">
                Свопы Vantage
                <span className="ml-1 font-normal text-muted-foreground">
                  (USD / лот / сутки · на объём)
                </span>
              </div>
              <Table className="rounded-none">
                <TableHeader>
                  <TableRow>
                    <TableHead>Нога</TableHead>
                    <TableHead className="text-right">Покупка $/лот</TableHead>
                    <TableHead className="text-right">Продажа $/лот</TableHead>
                    <TableHead className="text-right">Покупка</TableHead>
                    <TableHead className="text-right">Продажа</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows
                    .filter((row) => vantSwapByCode[normalizeVantageTicker(row.code)] !== undefined)
                    .map((row) => {
                      const key = normalizeVantageTicker(row.code)
                      const swap = vantSwapByCode[key]
                      const longPerLot = swap?.swapLongUsdPerLot ?? null
                      const shortPerLot = swap?.swapShortUsdPerLot ?? null
                      const longPay =
                        longPerLot != null && row.qty > 0 ? longPerLot * row.qty : null
                      const shortPay =
                        shortPerLot != null && row.qty > 0 ? shortPerLot * row.qty : null
                      return (
                        <TableRow key={`vant-swap-${row.code}`}>
                          <TableCell
                            className="max-w-[120px] truncate font-medium"
                            title={row.code}
                          >
                            {row.code}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-muted-foreground">
                            {vantSwapLoading && longPerLot == null ? '…' : formatUsd(longPerLot)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-muted-foreground">
                            {vantSwapLoading && shortPerLot == null ? '…' : formatUsd(shortPerLot)}
                          </TableCell>
                          <TableCell
                            className={cn('text-right tabular-nums', fundingToneClass(longPay))}
                          >
                            {vantSwapLoading && longPay == null ? '…' : formatSignedUsd(longPay)}
                          </TableCell>
                          <TableCell
                            className={cn('text-right tabular-nums', fundingToneClass(shortPay))}
                          >
                            {vantSwapLoading && shortPay == null ? '…' : formatSignedUsd(shortPay)}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                </TableBody>
              </Table>
              {vantSwapError ? (
                <div className="text-[11px] text-destructive">
                  Не удалось загрузить свопы Vantage: {vantSwapError}
                </div>
              ) : (
                <div className="text-[10px] text-muted-foreground">
                  Знак брокера: «−» — списание, «+» — начисление · из symbol getDetail
                </div>
              )}
            </div>
          ) : null}

          {hasBybitfx ? (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-foreground">
                Свопы BybitFX
                <span className="ml-1 font-normal text-muted-foreground">
                  (своп брокера / лот · на объём)
                </span>
              </div>
              <Table className="rounded-none">
                <TableHeader>
                  <TableRow>
                    <TableHead>Нога</TableHead>
                    <TableHead className="text-right">Покупка /лот</TableHead>
                    <TableHead className="text-right">Продажа /лот</TableHead>
                    <TableHead className="text-right">Покупка</TableHead>
                    <TableHead className="text-right">Продажа</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows
                    .filter(
                      (row) => bybitfxSwapByCode[normalizeBybitfxTicker(row.code)] !== undefined,
                    )
                    .map((row) => {
                      const key = normalizeBybitfxTicker(row.code)
                      const swap = bybitfxSwapByCode[key]
                      const longPerLot = swap?.swapLongUsdPerLot ?? swap?.swapLong ?? null
                      const shortPerLot = swap?.swapShortUsdPerLot ?? swap?.swapShort ?? null
                      const longPay =
                        longPerLot != null && row.qty > 0 ? longPerLot * row.qty : null
                      const shortPay =
                        shortPerLot != null && row.qty > 0 ? shortPerLot * row.qty : null
                      return (
                        <TableRow key={`bybitfx-swap-${row.code}`}>
                          <TableCell
                            className="max-w-[120px] truncate font-medium"
                            title={row.code}
                          >
                            {row.code}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-muted-foreground">
                            {bybitfxSwapLoading && longPerLot == null
                              ? '…'
                              : formatUsd(longPerLot)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-muted-foreground">
                            {bybitfxSwapLoading && shortPerLot == null
                              ? '…'
                              : formatUsd(shortPerLot)}
                          </TableCell>
                          <TableCell
                            className={cn('text-right tabular-nums', fundingToneClass(longPay))}
                          >
                            {bybitfxSwapLoading && longPay == null
                              ? '…'
                              : formatSignedUsd(longPay)}
                          </TableCell>
                          <TableCell
                            className={cn('text-right tabular-nums', fundingToneClass(shortPay))}
                          >
                            {bybitfxSwapLoading && shortPay == null
                              ? '…'
                              : formatSignedUsd(shortPay)}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                </TableBody>
              </Table>
              {bybitfxSwapError ? (
                <div className="text-[11px] text-destructive">
                  Не удалось загрузить свопы BybitFX: {bybitfxSwapError}
                </div>
              ) : (
                <div className="text-[10px] text-muted-foreground">
                  Знак брокера: «−» — списание, «+» — начисление · из symbol swap Bybit CFD
                </div>
              )}
            </div>
          ) : null}
        </TabsContent>

        <TabsContent value="info" className="mt-0 space-y-3 outline-none">
          {!fairApplicable ? (
            <div className="py-4 text-center text-xs text-muted-foreground">
              Справедливая и ставки — для SI/USDRUBF…, GLDRUBF/GL-*, SLVRUBF/SL-* и
              тройников GLDRUBF×oz/SI/GOLD (не USDRUBF)
            </div>
          ) : fairLoading && fairInfo == null ? (
            <div className="py-4 text-center text-xs text-muted-foreground">Загрузка ставок…</div>
          ) : fairError && fairInfo == null ? (
            <div className="text-[11px] text-destructive">Не удалось загрузить ставки: {fairError}</div>
          ) : fairInfo ? (
            <div className="space-y-2">
              <div className="text-[11px] font-medium text-foreground">
                Справедливая · {fairInfo.chartSpotCode}/{fairInfo.futuresCode}
              </div>
              <Table className="rounded-none">
                <TableBody>
                  <TableRow>
                    <TableCell className="text-muted-foreground">Спот (базис)</TableCell>
                    <TableCell className="text-right tabular-nums font-medium">
                      {fairInfo.spotCode}
                    </TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="text-muted-foreground">Ставка ЦБ РФ</TableCell>
                    <TableCell className="text-right tabular-nums font-medium">
                      {formatAnnualPct(fairInfo.rubAnnual)}
                      <span className="ml-1 text-[10px] font-normal text-muted-foreground">
                        {fairInfo.rubSource === 'live' ? 'live' : 'fallback'}
                      </span>
                    </TableCell>
                  </TableRow>
                  {fairInfo.foreignRate !== 'NONE' ? (
                    <TableRow>
                      <TableCell className="text-muted-foreground">
                        {fairForeignRateLabel(fairInfo.foreignRate)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums font-medium">
                        {formatAnnualPct(fairInfo.foreignAnnual)}
                        <span className="ml-1 text-[10px] font-normal text-muted-foreground">
                          {fairInfo.foreignSource === 'live' ? 'live' : 'fallback'}
                        </span>
                      </TableCell>
                    </TableRow>
                  ) : null}
                  <TableRow>
                    <TableCell className="text-muted-foreground">Экспирация</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {fairInfo.expiryLabel ?? '—'}
                      {fairInfo.daysToExpiry != null ? (
                        <span className="ml-1 text-[10px] text-muted-foreground">
                          ({fairInfo.daysToExpiry.toFixed(1)} дн.)
                        </span>
                      ) : null}
                    </TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="text-muted-foreground">Срок (дни / 365)</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {fairInfo.tau != null ? fairInfo.tau.toFixed(4) : '—'}
                    </TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="text-muted-foreground">Справедливая цена</TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">
                      {fairInfo.fairValue != null
                        ? fairInfo.fairValue.toLocaleString('ru-RU', {
                            maximumFractionDigits: 4,
                          })
                        : '—'}
                    </TableCell>
                  </TableRow>
                  {fairCustomOffsets.map((offset) => (
                    <TableRow key={`fair-off-${offset}`}>
                      <TableCell className="text-muted-foreground">
                        {formatFairOffsetLabel(offset)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums font-semibold">
                        {fairInfo.fairValue != null
                          ? (fairInfo.fairValue + offset).toLocaleString('ru-RU', {
                              maximumFractionDigits: 4,
                            })
                          : '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className="text-[10px] text-muted-foreground">
                {fairInfo.invertChartOrder
                  ? fairInfo.foreignRate === 'NONE'
                    ? `Справедливая = 100 / (1 + ставка ЦБ·срок); спот ${fairInfo.spotCode}`
                    : `Справедливая = 100 × (1 + ${fairForeignRateShort(fairInfo.foreignRate)}·срок) / (1 + ставка ЦБ·срок); спот ${fairInfo.spotCode}`
                  : `Справедливая = 100 × (1 + ставка ЦБ·срок) / (1 + ${fairForeignRateShort(fairInfo.foreignRate)}·срок)`}
              </div>
            </div>
          ) : null}
        </TabsContent>
      </Tabs>
    </div>
  )
}

interface LevelFieldProps {
  /** Подпись поля */
  label: string
  /** Строковое значение инпута */
  value: string
  /** Изменение */
  onChange: (next: string) => void
  /** Рассчитанный PnL ₽ */
  pnl: number | null
}

function LevelField({ label, value, onChange, pnl }: LevelFieldProps) {
  const pnlClass =
    pnl == null || pnl === 0
      ? 'text-[rgb(209,212,220)]'
      : pnl > 0
        ? 'text-[#22ab94]'
        : 'text-[#f23645]'

  return (
    <label className="flex flex-col gap-1">
      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</span>
      <Input
        type="number"
        step="0.001"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="—"
        className="h-8 w-full text-right tabular-nums"
      />
      <span className={cn('text-right text-[12px] font-semibold tabular-nums', pnlClass)}>
        {formatSignedRub(pnl)}
      </span>
    </label>
  )
}

/**
 * Базовый объём 1-й ноги, чтобы resolveLegLots дал `legQty` на ноге `legIndex`.
 * Учитывает дробные forex-лоты (0.01 из Xpbee).
 */
function baseLotsFromEditedLeg(pair: ArbPair, legIndex: number, legQty: number): number {
  const ratios = pair.lotRatios
  const ratio = ratios[legIndex]
  const baseRatio = ratios[0]
  if (ratio == null || !(ratio > 0) || baseRatio == null || !(baseRatio > 0) || !(legQty > 0)) {
    return pair.defaultBaseLots
  }
  if (legIndex === 0) {
    return roundLotQty(legQty)
  }
  const next = roundLotQty((legQty * baseRatio) / ratio)
  return next > 0 ? next : pair.defaultBaseLots
}

function formatRatio(value: number): string {
  if (Number.isInteger(value)) {
    return String(value)
  }
  return value.toLocaleString('ru-RU', { maximumFractionDigits: 2 })
}

function formatRub(value: number | null): string {
  if (value == null || !Number.isFinite(value)) {
    return '—'
  }
  return `${value.toLocaleString('ru-RU', {
    maximumFractionDigits: 0,
  })} ₽`
}

/** Коэффициент пропа: 2 или 1,5. */
function formatPropCoef(value: number): string {
  return value.toLocaleString('ru-RU', { maximumFractionDigits: 2 })
}

/** Годовая ставка как процент. */
function formatAnnualPct(annual: number): string {
  if (!(annual > 0) || !Number.isFinite(annual)) {
    return '—'
  }
  return `${(annual * 100).toLocaleString('ru-RU', {
    maximumFractionDigits: 2,
  })}%`
}

/** Подпись иностранной ставки в таблице Инфо. */
function fairForeignRateLabel(rate: 'USD' | 'EUR' | 'CNY' | 'NONE'): string {
  if (rate === 'NONE') {
    return '—'
  }
  if (rate === 'USD') {
    return 'Ставка ФРС (EFFR)'
  }
  if (rate === 'CNY') {
    return 'Ставка LPR Китая'
  }
  return 'Ставка ЕЦБ'
}

/** Подпись кастомного отклонения fair. */
function formatFairOffsetLabel(offset: number): string {
  const sign = offset > 0 ? '+' : ''
  return `Fair ${sign}${offset.toLocaleString('ru-RU')}`
}

/** Короткое имя ставки в формуле. */
function fairForeignRateShort(rate: 'USD' | 'EUR' | 'CNY' | 'NONE'): string {
  if (rate === 'NONE') {
    return '0'
  }
  if (rate === 'USD') {
    return 'ставка ФРС'
  }
  if (rate === 'CNY') {
    return 'ставка LPR'
  }
  return 'ставка ЕЦБ'
}

/** РЕПО с копейками (как в брокерском примере). */
function formatRepoRub(value: number | null): string {
  if (value == null || !Number.isFinite(value)) {
    return '—'
  }
  return `${value.toLocaleString('ru-RU', {
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
  })} ₽`
}

/** Читает сохранённый депозит. */
function loadDepositInput(): string {
  try {
    const raw = localStorage.getItem(DEPOSIT_STORAGE_KEY)
    if (raw == null || raw.trim() === '') {
      return ''
    }
    return raw
  } catch {
    return ''
  }
}

/** Сохраняет депозит в localStorage. */
function persistDepositInput(raw: string): void {
  try {
    if (raw.trim() === '') {
      localStorage.removeItem(DEPOSIT_STORAGE_KEY)
      return
    }
    localStorage.setItem(DEPOSIT_STORAGE_KEY, raw)
  } catch {
    // ignore quota / private mode
  }
}

/** Парсит депозит из инпута. */
function parseDeposit(raw: string): number | null {
  const n = Number(raw.replace(/\s/g, '').replace(',', '.'))
  if (!Number.isFinite(n) || n < 0) {
    return null
  }
  return n
}

function formatSignedRub(value: number | null): string {
  if (value == null || !Number.isFinite(value)) {
    return '—'
  }
  const rounded = Math.round(value)
  const sign = rounded > 0 ? '+' : ''
  return `${sign}${rounded.toLocaleString('ru-RU')} ₽`
}

/** ₽/лот фандинга с копейками. */
function formatFundingRub(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) {
    return '—'
  }
  return `${value.toLocaleString('ru-RU', {
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  })} ₽`
}

/** USD без знака (ставка $/лот). */
function formatUsd(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) {
    return '—'
  }
  return `${value.toLocaleString('ru-RU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  })} $`
}

/** USD со знаком для свопа на объём. */
function formatSignedUsd(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) {
    return '—'
  }
  const sign = value > 0 ? '+' : ''
  return `${sign}${value.toLocaleString('ru-RU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  })} $`
}

function fundingToneClass(value: number | null): string {
  if (value == null || value === 0) {
    return ''
  }
  return value > 0 ? 'profitCell' : 'lossCell'
}

/** Короткая подпись CEX-ноги в шапке. */
function shortCexLegLabel(code: string): string {
  const raw = code.trim()
  const idx = raw.indexOf(':')
  if (idx <= 0) {
    return raw
  }
  return `${raw.slice(0, idx)}:${raw.slice(idx + 1)}`
}

/**
 * Оценка фандинга в USD на 1 лот за интервал.
 * Нотионал = mark × contractMultiplier (Gate quanto, иначе 1).
 */
function calcCexFundingUsdPerLot(
  rate: number | null,
  markPrice: number | null,
  contractMultiplier: number,
): number | null {
  if (rate == null || !Number.isFinite(rate)) {
    return null
  }
  if (markPrice == null || !(markPrice > 0) || !Number.isFinite(markPrice)) {
    return null
  }
  const mult =
    Number.isFinite(contractMultiplier) && contractMultiplier > 0 ? contractMultiplier : 1
  return rate * markPrice * mult
}

/** Ставка CEX-фандинга: доля за интервал → %/Nч. */
function formatCexFundingRate(
  rate: number | null,
  intervalHours: number | null,
): string {
  if (rate == null || !Number.isFinite(rate)) {
    return '—'
  }
  const formatted = new Intl.NumberFormat('ru-RU', {
    style: 'percent',
    minimumFractionDigits: 3,
    maximumFractionDigits: 4,
    signDisplay: 'exceptZero',
  }).format(rate)
  const hours =
    intervalHours != null && intervalHours > 0 ? intervalHours : 1
  const hoursLabel = Number.isInteger(hours) ? String(hours) : hours.toFixed(1)
  return `${formatted.replace(/[\s\u00A0]+(?=%)/g, '')}/${hoursLabel}ч`
}

/** Макс. плечо CEX. */
function formatCexMaxLeverage(leverage: number | null): string {
  if (leverage == null || !Number.isFinite(leverage) || leverage <= 0) {
    return '—'
  }
  return `x${Math.round(leverage)}`
}

function formatLevel(value: number): string {
  return value.toLocaleString('en-US', {
    useGrouping: false,
    maximumFractionDigits: 4,
    minimumFractionDigits: 0,
  })
}

function parseLevel(raw: string): number | null {
  const n = Number(raw.replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/**
 * Тейк всегда +, стоп всегда − (по |Δ| от текущей).
 */
function signedLevelPnl(
  current: number | null | undefined,
  target: number | null | undefined,
  pointValueRub: number | null | undefined,
  kind: 'take' | 'stop',
): number | null {
  const raw = calcSpreadMovePnlRub(current, target, pointValueRub)
  if (raw == null) {
    return null
  }
  const abs = Math.abs(raw)
  return kind === 'take' ? abs : -abs
}
