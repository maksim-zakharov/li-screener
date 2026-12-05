import React, { useMemo, useState } from 'react';
import { Settings } from 'lucide-react';
import { ChartEmbedTfToolbar } from '@/ClusterChart/deps/components/ChartEmbedTfToolbar';
import { Button } from '@/components/ui/button';
import {
  CLUSTER_CHART_TF_OPTIONS,
  type ClusterChartColumn,
} from './cluster-chart-build';
import {
  CLUSTER_CHART_PANE_DIVIDER,
  CLUSTER_CHART_PRICE_AXIS_W,
  CLUSTER_CHART_TAPE_DIVIDER,
  countClusterChartPriceDecimals,
  formatClusterChartPrice,
  formatClusterChartQtyExact,
} from './cluster-chart-draw';
import {
  ClusterChartSettingsDialog,
  type ClusterChartSettingsValues,
} from './ClusterChartSettingsDialog';
import {
  ClusterChartTapeSettingsDialog,
  type ClusterChartTapeSettingsValues,
} from './ClusterChartTapeSettingsDialog';
import {
  formatClusterChartPositionHudLine,
  type ClusterChartPositionRow,
} from './cluster-chart-position';
import type { ScalpingOrderbookQtyFormat } from '@/ClusterChart/deps/Scalping/scalping-orderbook-draw';
import {
  CLUSTER_CHART_TAPE_DEFAULT_AGGREGATE_MS,
  CLUSTER_CHART_TAPE_DEFAULT_HIDE_FILTERED,
  CLUSTER_CHART_TAPE_DEFAULT_QTY_FORMAT,
} from './cluster-chart-tape-settings';
import { cn } from '@/lib/utils';

export interface ClusterChartHudProps {
  /** Текущий ТФ, мс */
  bucketMs: number;
  /** Смена ТФ */
  onBucketMsChange: (bucketMs: number) => void;
  /** Колонка для OHLCV (hover или последняя) */
  column: ClusterChartColumn | null;
  /** Шаг цены для decimals */
  tick: number;
  /** disabled переключателя ТФ */
  disabled?: boolean;
  /** Строка фильтра мин. объёма */
  minVolumeFilterInput: string;
  /** Смена фильтра (после сохранения модалки) */
  onMinVolumeFilterInputChange?: (value: string) => void;
  /** Доступны ли крупные сделки для тикера */
  largeTradesAvailable?: boolean;
  /** Крупные сделки включены */
  largeTradesEnabled?: boolean;
  /** Смена флага showLargeTrades */
  onLargeTradesEnabledChange?: (enabled: boolean) => void;
  /** Лента принтов включена */
  tapeEnabled?: boolean;
  /** Ширина ленты, px (0 — выкл.; для позиции кнопки настроек) */
  tapeW?: number;
  /** Вкл/выкл ленты принтов */
  onTapeEnabledChange?: (enabled: boolean) => void;
  /** Агрегация тиков ленты, мс */
  tapeAggregateMs?: number;
  /** Смена агрегации ленты */
  onTapeAggregateMsChange?: (ms: number) => void;
  /** Формат объёма ленты */
  tapeQtyFormat?: ScalpingOrderbookQtyFormat;
  /** Смена формата объёма ленты */
  onTapeQtyFormatChange?: (format: ScalpingOrderbookQtyFormat) => void;
  /** Фильтр мин. объёма ленты */
  tapeMinVolumeFilterInput?: string;
  /** Смена фильтра ленты */
  onTapeMinVolumeFilterInputChange?: (value: string) => void;
  /** Скрывать тики ниже порога */
  tapeHideFilteredTicks?: boolean;
  /** Смена «скрывать отфильтрованные» */
  onTapeHideFilteredTicksChange?: (hide: boolean) => void;
  /** Док/HUD позиций */
  positionsEnabled?: boolean;
  /** Вкл/выкл позиций */
  onPositionsEnabledChange?: (enabled: boolean) => void;
  /** Таймлайн (тайминг) */
  timingEnabled?: boolean;
  /** Вкл/выкл тайминга */
  onTimingEnabledChange?: (enabled: boolean) => void;
  /** Подсветка айсбергов */
  icesEnabled?: boolean;
  /** Вкл/выкл айсбергов */
  onIcesEnabledChange?: (enabled: boolean) => void;
  /** Строка фильтра мин. объёма айс */
  iceMinVolumeFilterInput?: string;
  /** Смена фильтра айс (после сохранения модалки) */
  onIceMinVolumeFilterInputChange?: (value: string) => void;
  /** Айс по рынку */
  marketIcesEnabled?: boolean;
  /** Вкл/выкл айс по рынку */
  onMarketIcesEnabledChange?: (enabled: boolean) => void;
  /** Фильтр мин. объёма «айс по рынку» */
  marketIceMinVolumeFilterInput?: string;
  /** Смена фильтра «айс по рынку» */
  onMarketIceMinVolumeFilterInputChange?: (value: string) => void;
  /** Компактная строка позиции (market-ice) */
  positionRow?: ClusterChartPositionRow | null;
  /** Догрузка истории (компактно справа от OHLCV, не fullscreen) */
  loadingMore?: boolean;
}

/**
 * HUD: ТФ слева сверху, OHLCV, кнопка настроек справа сверху.
 */
export const ClusterChartHud: React.FC<ClusterChartHudProps> = ({
  bucketMs,
  onBucketMsChange,
  column,
  tick,
  disabled = false,
  minVolumeFilterInput,
  onMinVolumeFilterInputChange,
  largeTradesAvailable = false,
  largeTradesEnabled = false,
  onLargeTradesEnabledChange,
  tapeEnabled = true,
  tapeW = 0,
  onTapeEnabledChange,
  tapeAggregateMs = CLUSTER_CHART_TAPE_DEFAULT_AGGREGATE_MS,
  onTapeAggregateMsChange,
  tapeQtyFormat = CLUSTER_CHART_TAPE_DEFAULT_QTY_FORMAT,
  onTapeQtyFormatChange,
  tapeMinVolumeFilterInput = '',
  onTapeMinVolumeFilterInputChange,
  tapeHideFilteredTicks = CLUSTER_CHART_TAPE_DEFAULT_HIDE_FILTERED,
  onTapeHideFilteredTicksChange,
  positionsEnabled = false,
  onPositionsEnabledChange,
  timingEnabled = false,
  onTimingEnabledChange,
  icesEnabled = false,
  onIcesEnabledChange,
  iceMinVolumeFilterInput = '',
  onIceMinVolumeFilterInputChange,
  marketIcesEnabled = false,
  onMarketIcesEnabledChange,
  marketIceMinVolumeFilterInput = '',
  onMarketIceMinVolumeFilterInputChange,
  positionRow = null,
  loadingMore = false,
}) => {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tapeSettingsOpen, setTapeSettingsOpen] = useState(false);

  const tfOptions = useMemo(
    () =>
      CLUSTER_CHART_TF_OPTIONS.map((option) => ({
        value: String(option.bucketMs),
        label: option.label,
      })),
    [],
  );

  const decimals = Math.max(0, countClusterChartPriceDecimals(tick > 0 ? tick : 1));
  const up = column != null && !(column.open > 0 && column.close < column.open);
  const accentClass = up ? 'text-[color:var(--bds-green-700-normal)]' : 'text-destructive';
  const volume = column != null ? column.totalBuy + column.totalSell : 0;
  const change =
    column != null && column.open > 0 ? column.close - column.open : null;
  const positionHudLine = formatClusterChartPositionHudLine(positionRow);
  const positionToneClass =
    positionRow != null && positionRow.qty > 0
      ? 'text-emerald-500'
      : positionRow != null && positionRow.qty < 0
        ? 'text-red-500'
        : 'text-muted-foreground';

  const canOpenSettings =
    onMinVolumeFilterInputChange != null ||
    onTapeEnabledChange != null ||
    onPositionsEnabledChange != null ||
    onTimingEnabledChange != null ||
    onIcesEnabledChange != null ||
    onIceMinVolumeFilterInputChange != null ||
    onMarketIcesEnabledChange != null ||
    onMarketIceMinVolumeFilterInputChange != null ||
    (largeTradesAvailable && onLargeTradesEnabledChange != null);

  /** Параметры ленты — только когда лента включена (вкл/выкл в настройках графика). */
  const canOpenTapeSettings =
    tapeEnabled &&
    (onTapeAggregateMsChange != null ||
      onTapeQtyFormatChange != null ||
      onTapeMinVolumeFilterInputChange != null ||
      onTapeHideFilteredTicksChange != null);

  const handleSettingsSave = (next: ClusterChartSettingsValues) => {
    onMinVolumeFilterInputChange?.(next.minVolumeFilterInput);
    onTapeEnabledChange?.(next.tapeEnabled);
    onPositionsEnabledChange?.(next.positionsEnabled);
    onTimingEnabledChange?.(next.timingEnabled);
    onIcesEnabledChange?.(next.icesEnabled);
    onIceMinVolumeFilterInputChange?.(next.iceMinVolumeFilterInput);
    onMarketIcesEnabledChange?.(next.marketIcesEnabled);
    onMarketIceMinVolumeFilterInputChange?.(next.marketIceMinVolumeFilterInput);
    if (largeTradesAvailable) {
      onLargeTradesEnabledChange?.(next.largeTradesEnabled);
    }
  };

  const handleTapeSettingsSave = (next: ClusterChartTapeSettingsValues) => {
    onTapeAggregateMsChange?.(next.tapeAggregateMs);
    onTapeQtyFormatChange?.(next.tapeQtyFormat);
    onTapeMinVolumeFilterInputChange?.(next.tapeMinVolumeFilterInput);
    onTapeHideFilteredTicksChange?.(next.tapeHideFilteredTicks);
  };

  return (
    <>
      <div
        className="pointer-events-none absolute left-0 top-0 z-10 flex max-w-[min(100%,480px)] flex-col gap-1.5"
        data-slot="cluster-chart-hud"
      >
        <div className="pointer-events-auto flex flex-wrap items-center gap-2">
          <ChartEmbedTfToolbar
            options={tfOptions}
            value={String(bucketMs)}
            disabled={disabled}
            aria-label="Таймфрейм кластеров"
            onChange={(value) => {
              const next = Number(value);
              if (Number.isFinite(next) && next > 0) onBucketMsChange(next);
            }}
          />
        </div>

        {column || loadingMore ? (
          <div className="pointer-events-none flex flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded bg-background/75 px-1.5 py-1 text-[11px] leading-tight tabular-nums backdrop-blur-[2px]">
            {column ? (
              <>
                <span className="text-muted-foreground">
                  O{' '}
                  <span className="text-foreground">
                    {formatClusterChartPrice(column.open, decimals)}
                  </span>
                </span>
                <span className="text-muted-foreground">
                  H{' '}
                  <span className="text-foreground">
                    {formatClusterChartPrice(column.high, decimals)}
                  </span>
                </span>
                <span className="text-muted-foreground">
                  L{' '}
                  <span className="text-foreground">
                    {formatClusterChartPrice(column.low, decimals)}
                  </span>
                </span>
                <span className="text-muted-foreground">
                  C{' '}
                  <span className={accentClass}>
                    {formatClusterChartPrice(column.close, decimals)}
                  </span>
                </span>
                {change != null && Number.isFinite(change) ? (
                  <span className={accentClass}>
                    {`${change >= 0 ? '+' : '−'}${formatClusterChartPrice(Math.abs(change), decimals)}`}
                  </span>
                ) : null}
                <span className="text-muted-foreground">
                  V{' '}
                  <span className="text-foreground">
                    {formatClusterChartQtyExact(volume) || '0'}
                  </span>
                </span>
              </>
            ) : null}
            {loadingMore ? (
              <span className="text-muted-foreground" aria-live="polite">
                Догрузка…
              </span>
            ) : null}
          </div>
        ) : null}

        {positionsEnabled && positionHudLine ? (
          <div
            className={cn(
              'pointer-events-none rounded bg-background/75 px-1.5 py-1 text-[11px] leading-tight tabular-nums backdrop-blur-[2px]',
              positionToneClass,
            )}
            data-slot="cluster-chart-position-hud"
          >
            {positionHudLine}
          </div>
        ) : null}
      </div>

      {canOpenSettings ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-slot="cluster-chart-settings"
          className="pointer-events-auto absolute top-1 z-20 size-6 rounded bg-transparent text-muted-foreground shadow-none hover:bg-transparent hover:text-foreground"
          style={{
            // Правый край зоны кластеров (слева от ленты или оси).
            right:
              CLUSTER_CHART_PRICE_AXIS_W +
              CLUSTER_CHART_PANE_DIVIDER +
              (tapeW > 0 ? tapeW + CLUSTER_CHART_TAPE_DIVIDER : 0) +
              4,
          }}
          title="Настройки кластеров"
          aria-label="Настройки кластеров"
          onClick={(e) => {
            e.stopPropagation();
            setSettingsOpen(true);
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
          }}
        >
          <Settings className="size-3.5" />
        </Button>
      ) : null}

      {canOpenTapeSettings ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-slot="cluster-chart-tape-settings"
          className="pointer-events-auto absolute top-1 z-20 size-6 rounded bg-transparent text-muted-foreground shadow-none hover:bg-transparent hover:text-foreground"
          style={{
            // Правый край ленты у оси цены (как в скальперском стакане).
            right: CLUSTER_CHART_PRICE_AXIS_W + CLUSTER_CHART_PANE_DIVIDER + 2,
          }}
          title="Настройки ленты"
          aria-label="Настройки ленты"
          onClick={(e) => {
            e.stopPropagation();
            setTapeSettingsOpen(true);
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
          }}
        >
          <Settings className="size-3.5" />
        </Button>
      ) : null}

      <ClusterChartSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        values={{
          minVolumeFilterInput,
          largeTradesEnabled,
          icesEnabled,
          iceMinVolumeFilterInput,
          marketIcesEnabled,
          marketIceMinVolumeFilterInput,
          tapeEnabled,
          positionsEnabled,
          timingEnabled,
        }}
        onSave={handleSettingsSave}
        largeTradesAvailable={largeTradesAvailable}
      />

      <ClusterChartTapeSettingsDialog
        open={tapeSettingsOpen}
        onOpenChange={setTapeSettingsOpen}
        values={{
          tapeAggregateMs,
          tapeQtyFormat,
          tapeMinVolumeFilterInput,
          tapeHideFilteredTicks,
        }}
        onSave={handleTapeSettingsSave}
      />
    </>
  );
};
