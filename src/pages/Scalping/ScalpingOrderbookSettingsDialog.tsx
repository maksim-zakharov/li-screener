// @ts-nocheck
import React, { useEffect, useState } from 'react';
import { Button } from '../../components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { NumberInputWithSlider } from '../../components/ui/number-input-with-slider';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { RadioGroup, RadioGroupItem } from '../../components/ui/radio-group';
import { Switch } from '../../components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import {
  cryptoArbsUnderlineTabTriggerClassName,
  cryptoArbsUnderlineTabsListClassName,
} from '../../CryptoArbs/components/cryptoArbsUnderlineTabs';
import { cn } from '../../lib/utils';
import type { ScalpingOrderbookQtyFormat, ScalpingOrderbookVolumeUnit } from './scalping-orderbook-draw';
import {
  BYBIT_ORDERBOOK_DEPTHS,
  defaultScalpingOrderbookTickerSettings,
  MOEX_ORDERBOOK_DEPTHS,
  normalizeBybitOrderbookDepth,
  normalizeMoexOrderbookDepth,
  SCALPING_ORDERBOOK_DEFAULT_AVG_VOLUME_WINDOW_SEC,
  SCALPING_ORDERBOOK_DEFAULT_TICKS_AGGREGATE_MS,
  SCALPING_ORDERBOOK_MAX_TICKS_AGGREGATE_MS,
  SCALPING_ORDERBOOK_MIN_TICKS_AGGREGATE_MS,
  SCALPING_ORDERBOOK_TICKS_AGGREGATE_STEP_MS,
  type BybitOrderbookDepthKind,
  type ScalpingOrderbookDataSource,
  type ScalpingOrderbookTickerSettings,
} from './scalping-orderbook-settings';
import { normalizeScalpingOrderbookAvgVolumeWindowSec } from './scalping-orderbook-volume-rates';

export type { ScalpingOrderbookDataSource };

/** Свотч крупного объёма 1 (как в draw). */
const LARGE_VOLUME_1_SWATCH = 'rgba(249, 115, 22, 0.85)';
/** Свотч крупного объёма 2 (фиолетовый, как плотность в реплее). */
const LARGE_VOLUME_2_SWATCH = 'rgba(139, 92, 246, 0.9)';
/** Свотч золотой полосы. */
const VOLUME_GOLD_SWATCH = 'rgba(234, 179, 8, 0.85)';

export interface ScalpingOrderbookSettingsDialogProps {
  /** Открыта ли модалка */
  open: boolean;
  /** Смена открытия */
  onOpenChange: (open: boolean) => void;
  /** Подпись тикера в заголовке */
  tickerLabel: string;
  /** Текущие настройки */
  values: ScalpingOrderbookTickerSettings;
  /** Сохранить настройки */
  onSave: (next: ScalpingOrderbookTickerSettings) => void;
  /**
   * Показать переключатель «Данные Alor / FSR» (admin + ключ FSR).
   * Только для live MOEX-стакана; в реплее/CEX не передавать.
   */
  showFsrDataSourceToggle?: boolean;
  /**
   * Показать «Показывать позицию из FSR» (только admin).
   * Live MOEX; в реплее/CEX не передавать.
   */
  showFsrPositionToggle?: boolean;
  /**
   * Показать переключатель глубины Bybit (50 / 200 / 1000).
   * Рынок задаётся {@link bybitOrderbookDepthKind}.
   */
  showBybitOrderbookDepthToggle?: boolean;
  /**
   * @deprecated используйте {@link showBybitOrderbookDepthToggle} + kind=spot
   */
  showBybitSpotDepthToggle?: boolean;
  /** Spot или linear для переключателя глубины Bybit. */
  bybitOrderbookDepthKind?: BybitOrderbookDepthKind;
  /**
   * Показать переключатель глубины MOEX/Alor (10 / 20 / 50).
   * Только live MOEX-стакан.
   */
  showMoexOrderbookDepthToggle?: boolean;
  /** Смена источника данных — сразу (книга + лента для этого тикера) */
  onDataSourceChange?: (source: ScalpingOrderbookDataSource) => void;
  /** Дефолт для сброса и fallback при сохранении невалидных чисел */
  defaultsFactory?: () => ScalpingOrderbookTickerSettings;
}

/**
 * Модалка настроек canvas-стакана для конкретного тикера.
 */
export const ScalpingOrderbookSettingsDialog: React.FC<ScalpingOrderbookSettingsDialogProps> = ({
  open,
  onOpenChange,
  tickerLabel,
  values,
  onSave,
  showFsrDataSourceToggle = false,
  showFsrPositionToggle = false,
  showBybitOrderbookDepthToggle = false,
  showBybitSpotDepthToggle = false,
  bybitOrderbookDepthKind = 'spot',
  showMoexOrderbookDepthToggle = false,
  onDataSourceChange,
  defaultsFactory = defaultScalpingOrderbookTickerSettings,
}) => {
  const showBybitDepth =
    showBybitOrderbookDepthToggle || showBybitSpotDepthToggle;
  const bybitDepthKind: BybitOrderbookDepthKind =
    showBybitSpotDepthToggle && !showBybitOrderbookDepthToggle
      ? 'spot'
      : bybitOrderbookDepthKind;
  const [draft, setDraft] = useState<ScalpingOrderbookTickerSettings>(values);
  const [volumeRowFillInput, setVolumeRowFillInput] = useState(String(values.volumeRowFill));
  const [largeVolume1Input, setLargeVolume1Input] = useState(String(values.largeVolume1));
  const [largeVolume2Input, setLargeVolume2Input] = useState(String(values.largeVolume2));
  const [ticksMinLotsInput, setTicksMinLotsInput] = useState(String(values.ticksMinLots));
  const [avgVolumeWindowSecInput, setAvgVolumeWindowSecInput] = useState(
    String(values.avgVolumeWindowSec),
  );

  useEffect(() => {
    if (!open) return;
    setDraft(values);
    setVolumeRowFillInput(String(values.volumeRowFill));
    setLargeVolume1Input(String(values.largeVolume1));
    setLargeVolume2Input(String(values.largeVolume2));
    setTicksMinLotsInput(String(values.ticksMinLots));
    setAvgVolumeWindowSecInput(String(values.avgVolumeWindowSec));
  }, [open, values]);

  const patchDraft = (patch: Partial<ScalpingOrderbookTickerSettings>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
  };

  const handleSave = () => {
    const defaults = defaultsFactory();
    const volumeRowFill = Number(volumeRowFillInput.replace(',', '.'));
    const largeVolume1 = Number(largeVolume1Input.replace(',', '.'));
    const largeVolume2 = Number(largeVolume2Input.replace(',', '.'));
    const ticksMinLots = Number(ticksMinLotsInput.replace(',', '.'));
    const avgVolumeWindowSec = normalizeScalpingOrderbookAvgVolumeWindowSec(
      Number(avgVolumeWindowSecInput.replace(',', '.')),
      SCALPING_ORDERBOOK_DEFAULT_AVG_VOLUME_WINDOW_SEC,
    );
    onSave({
      dataSource: draft.dataSource,
      bybitSpotDepth: normalizeBybitOrderbookDepth(draft.bybitSpotDepth, defaults.bybitSpotDepth),
      bybitLinearDepth: normalizeBybitOrderbookDepth(
        draft.bybitLinearDepth,
        defaults.bybitLinearDepth,
      ),
      moexOrderbookDepth: normalizeMoexOrderbookDepth(
        draft.moexOrderbookDepth,
        defaults.moexOrderbookDepth,
      ),
      volumeRowFill:
        Number.isFinite(volumeRowFill) && volumeRowFill >= 1 ? volumeRowFill : defaults.volumeRowFill,
      largeVolume1: Number.isFinite(largeVolume1) && largeVolume1 >= 0 ? largeVolume1 : defaults.largeVolume1,
      largeVolume2: Number.isFinite(largeVolume2) && largeVolume2 >= 0 ? largeVolume2 : defaults.largeVolume2,
      ticksMinLots: Number.isFinite(ticksMinLots) && ticksMinLots >= 0 ? ticksMinLots : defaults.ticksMinLots,
      ticksHideFiltered: draft.ticksHideFiltered === true,
      ticksAggregateMs: draft.ticksAggregateMs,
      ticksVolumeUnit: draft.ticksVolumeUnit,
      tapeQtyFormat: draft.tapeQtyFormat,
      bookQtyFormat: draft.bookQtyFormat,
      avgVolumeWindowSec,
      bookCompression: draft.bookCompression,
      showFsrPosition: showFsrPositionToggle ? draft.showFsrPosition === true : false,
      useWebGl: draft.useWebGl === true,
      showClusterColumns: draft.showClusterColumns === true,
      clusterBucketMs: draft.clusterBucketMs,
      embeddedChartOpen: draft.embeddedChartOpen === true,
      bookCumulativeVolumes: draft.bookCumulativeVolumes === true,
      signalSoundsEnabled: draft.signalSoundsEnabled !== false,
    });
    onOpenChange(false);
  };

  const handleReset = () => {
    const defaults = defaultsFactory();
    setDraft(defaults);
    setVolumeRowFillInput(String(defaults.volumeRowFill));
    setLargeVolume1Input(String(defaults.largeVolume1));
    setLargeVolume2Input(String(defaults.largeVolume2));
    setTicksMinLotsInput(String(defaults.ticksMinLots));
    setAvgVolumeWindowSecInput(String(defaults.avgVolumeWindowSec));
  };

  const onTicksUnitChange = (value: string) => {
    const unit = value as ScalpingOrderbookVolumeUnit;
    if (unit !== 'lots' && unit !== 'notional') return;
    patchDraft({ ticksVolumeUnit: unit });
  };

  const onTapeQtyFormatChange = (value: string) => {
    const format = value as ScalpingOrderbookQtyFormat;
    if (format !== 'compact' && format !== 'exact') return;
    patchDraft({ tapeQtyFormat: format });
  };

  const onBookQtyFormatChange = (value: string) => {
    const format = value as ScalpingOrderbookQtyFormat;
    if (format !== 'compact' && format !== 'exact') return;
    patchDraft({ bookQtyFormat: format });
  };

  const onDataSourceRadioChange = (value: string) => {
    const next: ScalpingOrderbookDataSource = value === 'fsr' ? 'fsr' : 'alor';
    patchDraft({ dataSource: next });
    onDataSourceChange?.(next);
  };

  const onBybitDepthChange = (value: string) => {
    if (bybitDepthKind === 'linear') {
      const next = normalizeBybitOrderbookDepth(Number(value), draft.bybitLinearDepth);
      patchDraft({ bybitLinearDepth: next });
      return;
    }
    const next = normalizeBybitOrderbookDepth(Number(value), draft.bybitSpotDepth);
    patchDraft({ bybitSpotDepth: next });
  };

  const onMoexDepthChange = (value: string) => {
    const next = normalizeMoexOrderbookDepth(Number(value), draft.moexOrderbookDepth);
    patchDraft({ moexOrderbookDepth: next });
  };

  const title = tickerLabel.trim() ? `Настройки стакана · ${tickerLabel.trim()}` : 'Настройки стакана';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl" showCloseButton>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <Tabs defaultValue="ticks" className="w-full">
            <TabsList className={cn(cryptoArbsUnderlineTabsListClassName, 'w-full')}>
              <TabsTrigger value="ticks" className={cryptoArbsUnderlineTabTriggerClassName}>
                Тики
              </TabsTrigger>
              <TabsTrigger value="book" className={cryptoArbsUnderlineTabTriggerClassName}>
                Стакан
              </TabsTrigger>
              <TabsTrigger value="cluster" className={cryptoArbsUnderlineTabTriggerClassName}>
                Кластер
              </TabsTrigger>
            </TabsList>
            <TabsContent value="ticks" className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label className="text-xs text-foreground">Единица тиков (лента и фильтр)</Label>
                <RadioGroup
                  value={draft.ticksVolumeUnit}
                  onValueChange={onTicksUnitChange}
                  className="gap-2"
                >
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <RadioGroupItem value="lots" id="ob-ticks-lots" />
                    <span>Лоты</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <RadioGroupItem value="notional" id="ob-ticks-notional" />
                    <span>Деньги</span>
                  </label>
                </RadioGroup>
              </div>
              <label className="flex flex-col gap-1.5">
                <Label className="text-xs text-foreground">
                  {draft.ticksVolumeUnit === 'notional'
                    ? 'Показывать объём тиков от'
                    : 'Показывать объём тиков от'}
                </Label>
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  value={ticksMinLotsInput}
                  onChange={(e) => setTicksMinLotsInput(e.target.value)}
                  className="h-9 text-xs tabular-nums"
                />
                <span className="text-[11px] text-muted-foreground">
                  {draft.ticksVolumeUnit === 'notional'
                    ? '0 / пусто — без порога; значение в USDT (quote)'
                    : '0 / пусто — без порога; значение в лотах'}
                </span>
              </label>
              <div className="flex items-start justify-between gap-3 sm:col-span-2">
                <div className="grid min-w-0 flex-1 gap-1 leading-none">
                  <Label
                    htmlFor="ob-ticks-hide-filtered"
                    className="cursor-pointer text-xs font-medium text-foreground"
                  >
                    Скрывать отфильтрованные тики
                  </Label>
                  <span className="text-[11px] text-muted-foreground">
                    Выкл. — кружки/овалы обычного размера без цифр
                  </span>
                </div>
                <Switch
                  id="ob-ticks-hide-filtered"
                  checked={draft.ticksHideFiltered}
                  onCheckedChange={(checked) => patchDraft({ ticksHideFiltered: checked })}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor="ob-ticks-aggregate-ms" className="text-xs text-foreground">
                    Агрегация тиков, мс
                  </Label>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {draft.ticksAggregateMs} мс
                  </span>
                </div>
                <NumberInputWithSlider
                  id="ob-ticks-aggregate-ms"
                  min={SCALPING_ORDERBOOK_MIN_TICKS_AGGREGATE_MS}
                  max={SCALPING_ORDERBOOK_MAX_TICKS_AGGREGATE_MS}
                  step={SCALPING_ORDERBOOK_TICKS_AGGREGATE_STEP_MS}
                  value={draft.ticksAggregateMs}
                  onValueChange={(next) => patchDraft({ ticksAggregateMs: next })}
                  placeholder={String(SCALPING_ORDERBOOK_DEFAULT_TICKS_AGGREGATE_MS)}
                />
                <span className="text-[11px] text-muted-foreground">
                  Окно склейки сделок одной стороны в шарик. 0 — без агрегации; шаг{' '}
                  {SCALPING_ORDERBOOK_TICKS_AGGREGATE_STEP_MS} мс (по умолчанию{' '}
                  {SCALPING_ORDERBOOK_DEFAULT_TICKS_AGGREGATE_MS} мс)
                </span>
              </div>
              <div className="space-y-2">
                <Label className="text-xs text-foreground">Формат объёма в ленте</Label>
                <RadioGroup
                  value={draft.tapeQtyFormat}
                  onValueChange={onTapeQtyFormatChange}
                  className="gap-2"
                >
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <RadioGroupItem value="compact" id="ob-tape-qty-compact" />
                    <span>Compact (1.5K)</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <RadioGroupItem value="exact" id="ob-tape-qty-exact" />
                    <span>Точный (1500)</span>
                  </label>
                </RadioGroup>
              </div>
              <label className="flex flex-col gap-1.5">
                <Label className="text-xs text-foreground">Средний объём/с — период, сек</Label>
                <Input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder={String(SCALPING_ORDERBOOK_DEFAULT_AVG_VOLUME_WINDOW_SEC)}
                  value={avgVolumeWindowSecInput}
                  onChange={(e) => setAvgVolumeWindowSecInput(e.target.value)}
                  className="h-9 text-xs tabular-nums"
                />
                <span className="text-[11px] text-muted-foreground">
                  Окно для «Ср. объём/с» над лентой сделок (по умолчанию{' '}
                  {SCALPING_ORDERBOOK_DEFAULT_AVG_VOLUME_WINDOW_SEC} сек)
                </span>
              </label>
            </TabsContent>
            <TabsContent value="book" className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {showFsrDataSourceToggle ? (
                <div className="space-y-2">
                  <Label className="text-xs text-foreground">Данные Alor / FSR</Label>
                  <RadioGroup
                    value={draft.dataSource}
                    onValueChange={onDataSourceRadioChange}
                    className="gap-2"
                  >
                    <label className="flex cursor-pointer items-center gap-2 text-sm">
                      <RadioGroupItem value="alor" id="ob-data-source-alor" />
                      <span>Alor</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2 text-sm">
                      <RadioGroupItem value="fsr" id="ob-data-source-fsr" />
                      <span>FSR</span>
                    </label>
                  </RadioGroup>
                  <span className="text-[11px] text-muted-foreground">
                    Книга и лента только для этого тикера. Плотности на графике — отдельно в настройках
                    тикера.
                  </span>
                </div>
              ) : null}
              {showFsrPositionToggle ? (
                <div className="flex items-start justify-between gap-3">
                  <div className="grid min-w-0 flex-1 gap-1 leading-none">
                    <Label htmlFor="ob-show-fsr-position" className="cursor-pointer text-xs font-medium text-foreground">
                      Показывать позицию из FSR
                    </Label>
                    <span className="text-[11px] text-muted-foreground">
                      Футер и подсветка avg→mark по позиции Lite Invest вместо дневника.
                    </span>
                  </div>
                  <Switch
                    id="ob-show-fsr-position"
                    checked={draft.showFsrPosition === true}
                    onCheckedChange={(checked) => patchDraft({ showFsrPosition: checked })}
                  />
                </div>
              ) : null}
              {showBybitDepth ? (
                <div className="space-y-2">
                  <Label className="text-xs text-foreground">
                    {bybitDepthKind === 'linear'
                      ? 'Глубина стакана Bybit futures'
                      : 'Глубина стакана Bybit spot'}
                  </Label>
                  <RadioGroup
                    value={String(
                      bybitDepthKind === 'linear' ? draft.bybitLinearDepth : draft.bybitSpotDepth,
                    )}
                    onValueChange={onBybitDepthChange}
                    className="gap-2"
                  >
                    {BYBIT_ORDERBOOK_DEPTHS.map((depth) => (
                      <label
                        key={depth}
                        className="flex cursor-pointer items-center gap-2 text-sm"
                      >
                        <RadioGroupItem
                          value={String(depth)}
                          id={`ob-bybit-${bybitDepthKind}-depth-${depth}`}
                        />
                        <span>{depth} уровней</span>
                      </label>
                    ))}
                  </RadioGroup>
                  <span className="text-[11px] text-muted-foreground">
                    Частота пуша: 50 → 20 ms, 200 → 100 ms, 1000 → 200 ms
                  </span>
                </div>
              ) : null}
              {showMoexOrderbookDepthToggle ? (
                <div className="space-y-2">
                  <Label className="text-xs text-foreground">Глубина стакана MOEX</Label>
                  <RadioGroup
                    value={String(draft.moexOrderbookDepth)}
                    onValueChange={onMoexDepthChange}
                    className="gap-2"
                  >
                    {MOEX_ORDERBOOK_DEPTHS.map((depth) => (
                      <label
                        key={depth}
                        className="flex cursor-pointer items-center gap-2 text-sm"
                      >
                        <RadioGroupItem value={String(depth)} id={`ob-moex-depth-${depth}`} />
                        <span>{depth} уровней</span>
                      </label>
                    ))}
                  </RadioGroup>
                  <span className="text-[11px] text-muted-foreground">
                    Лимит Alor WS — 50 уровней
                  </span>
                </div>
              ) : null}
              <label className="flex flex-col gap-1.5">
                <span className="flex items-center gap-2">
                  <span
                    className="inline-block size-2.5 shrink-0 rounded-sm"
                    style={{ backgroundColor: VOLUME_GOLD_SWATCH }}
                    aria-hidden
                  />
                  <Label className="text-xs text-foreground">Заполнение строки объёма</Label>
                </span>
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="1000"
                  value={volumeRowFillInput}
                  onChange={(e) => setVolumeRowFillInput(e.target.value)}
                  className="h-9 text-xs tabular-nums"
                />
                <span className="text-[11px] text-muted-foreground">
                  Сколько лотов соответствует полной золотой полосе
                </span>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="flex items-center gap-2">
                  <span
                    className="inline-block size-2.5 shrink-0 rounded-sm"
                    style={{ backgroundColor: LARGE_VOLUME_1_SWATCH }}
                    aria-hidden
                  />
                  <Label className="text-xs text-foreground">Крупный объём 1</Label>
                </span>
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  value={largeVolume1Input}
                  onChange={(e) => setLargeVolume1Input(e.target.value)}
                  className="h-9 text-xs tabular-nums"
                />
                <span className="text-[11px] text-muted-foreground">
                  Оранжевая заливка зоны объёма. 0 — выкл.
                </span>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="flex items-center gap-2">
                  <span
                    className="inline-block size-2.5 shrink-0 rounded-sm"
                    style={{ backgroundColor: LARGE_VOLUME_2_SWATCH }}
                    aria-hidden
                  />
                  <Label className="text-xs text-foreground">Крупный объём 2</Label>
                </span>
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  value={largeVolume2Input}
                  onChange={(e) => setLargeVolume2Input(e.target.value)}
                  className="h-9 text-xs tabular-nums"
                />
                <span className="text-[11px] text-muted-foreground">
                  Фиолетовая заливка (как плотность, приоритетнее объёма 1). 0 — выкл.
                </span>
              </label>
              <div className="flex items-start justify-between gap-3 sm:col-span-2">
                <div className="grid min-w-0 flex-1 gap-1 leading-none">
                  <Label htmlFor="ob-use-webgl" className="cursor-pointer text-xs font-medium text-foreground">
                    Рисовать через WebGL
                  </Label>
                  <span className="text-[11px] text-muted-foreground">
                    Фоны, полосы объёма и шарики ленты на GPU; текст — Canvas 2D. По умолчанию выкл.
                  </span>
                </div>
                <Switch
                  id="ob-use-webgl"
                  checked={draft.useWebGl === true}
                  onCheckedChange={(checked) => patchDraft({ useWebGl: checked })}
                />
              </div>
              <div className="flex items-start justify-between gap-3 sm:col-span-2">
                <div className="grid min-w-0 flex-1 gap-1 leading-none">
                  <Label
                    htmlFor="ob-signal-sounds"
                    className="cursor-pointer text-xs font-medium text-foreground"
                  >
                    Озвучка сигналов
                  </Label>
                  <span className="text-[11px] text-muted-foreground">
                    Айсберги, плотности (появление / убрали / проели) и срабатывание сигнальных уровней.
                    По умолчанию вкл.
                  </span>
                </div>
                <Switch
                  id="ob-signal-sounds"
                  checked={draft.signalSoundsEnabled !== false}
                  onCheckedChange={(checked) => patchDraft({ signalSoundsEnabled: checked })}
                />
              </div>
            </TabsContent>
            <TabsContent value="cluster" className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex items-start justify-between gap-3 sm:col-span-2">
                <div className="grid min-w-0 flex-1 gap-1 leading-none">
                  <Label
                    htmlFor="ob-show-clusters"
                    className="cursor-pointer text-xs font-medium text-foreground"
                  >
                    Кластеры объёмов
                  </Label>
                  <span className="text-[11px] text-muted-foreground">
                    Столбики footprint слева от ленты. ТФ колонки — ПКМ по зоне кластеров. По умолчанию
                    выкл.
                  </span>
                </div>
                <Switch
                  id="ob-show-clusters"
                  checked={draft.showClusterColumns === true}
                  onCheckedChange={(checked) => patchDraft({ showClusterColumns: checked })}
                />
              </div>
              <div className="space-y-2">
                <Label className="text-xs text-foreground">Формат объёма</Label>
                <RadioGroup
                  value={draft.bookQtyFormat}
                  onValueChange={onBookQtyFormatChange}
                  className="gap-2"
                >
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <RadioGroupItem value="compact" id="ob-book-qty-compact" />
                    <span>Compact (1.5K)</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <RadioGroupItem value="exact" id="ob-book-qty-exact" />
                    <span>Точный (1500)</span>
                  </label>
                </RadioGroup>
                <span className="text-[11px] text-muted-foreground">
                  Подписи объёма в стакане и в ячейках кластеров
                </span>
              </div>
            </TabsContent>
          </Tabs>
        </DialogBody>
        <DialogFooter className="gap-2 px-5 pb-5 sm:justify-between">
          <Button type="button" variant="ghost" size="sm" onClick={handleReset}>
            Сбросить
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Отмена
            </Button>
            <Button type="button" size="sm" onClick={handleSave}>
              Сохранить
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
