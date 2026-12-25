// @ts-nocheck
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@max89701/react-bybit-uikit/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { Input } from '@max89701/react-bybit-uikit/input';
import { Label } from '@max89701/react-bybit-uikit/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@max89701/react-bybit-uikit/select';
import { Spinner } from '@max89701/react-bybit-uikit/spinner';
import { cn } from '../lib/utils';
import { useScalpingOrderbookShell } from '../pages/Scalping/ScalpingOrderbookCanvas';
import { resolveScalpingOrderbookPaneLayout } from '../pages/Scalping/scalping-orderbook-draw';
import {
  resolveQuickVolume,
  type QuickVolumeCryptoUnit,
  type QuickVolumeUiState,
} from './quick-volume.storage';

/** Селект плеча над слотами (крипта Bybit). */
export interface QuickVolumeLeverageProps {
  /** Текущее плечо из API (null — ещё нет / нет позиции). */
  value: number | null;
  /** Допустимые значения из instruments-info. */
  options: number[];
  /** Первая загрузка. */
  loading?: boolean;
  /** set-leverage в полёте. */
  disabled?: boolean;
  /** Выбор → родитель шлёт в API. */
  onChange: (leverage: number) => void;
}

export interface QuickVolumePanelProps {
  /** Текущее UI-состояние (контролируемое) */
  state: QuickVolumeUiState;
  /** Коммит нового состояния */
  onStateChange: (state: QuickVolumeUiState) => void;
  /** className обёртки */
  className?: string;
  /**
   * Раскладка:
   * - `chart` — левый нижний угол оверлея графика;
   * - `orderbook-tape` — угол секции ленты стакана (как в реплее).
   */
  layout?: 'chart' | 'orderbook-tape';
  /** Есть столбики кластеров слева (orderbook-tape) */
  showClusterColumns?: boolean;
  /** Рельс лимиток в стакане (orderbook-tape) */
  showOrderRail?: boolean;
  /** Нижняя полоса позиции (orderbook-tape) */
  showPositionBar?: boolean;
  /** Отступ снизу, px */
  bottomOffsetPx?: number;
  /**
   * Отступ справа для layout=chart, px (от края виджета).
   * Нужно покрыть ценовую шкалу и торговку на оси (last price / «+»), обычно ≥120.
   */
  rightOffsetPx?: number;
  /**
   * Кнопка USDT ↔ Coin над слотами (крипта).
   * При клике вызывается {@link onCryptoUnitToggle}.
   */
  showCryptoUnitToggle?: boolean;
  /** Переключить единицу объёма (родитель подставляет слоты другой единицы) */
  onCryptoUnitToggle?: () => void;
  /** Выпадающий список плеча над объёмами (крипта). */
  leverage?: QuickVolumeLeverageProps | null;
}

/**
 * Панель быстрого объёма: 1 клик — выбрать, 2 клика — редактировать ячейку.
 * Storage/инструмент снаружи — чтобы реплей и проект не делили localStorage.
 */
export const QuickVolumePanel: React.FC<QuickVolumePanelProps> = ({
  state,
  onStateChange,
  className,
  layout = 'chart',
  showClusterColumns = false,
  showOrderRail = false,
  showPositionBar = false,
  bottomOffsetPx = 4,
  rightOffsetPx = 128,
  showCryptoUnitToggle = false,
  onCryptoUnitToggle,
  leverage = null,
}) => {
  const [editIndex, setEditIndex] = useState<number | null>(null);
  const [editValue, setEditValue] = useState('');
  const [tapeLeftPx, setTapeLeftPx] = useState(0);
  const shell = useScalpingOrderbookShell();
  const layoutClusterColumns = shell?.showClusterColumns ?? showClusterColumns;
  const layoutClusterColumnCount = shell?.clusterSectionColumns;
  const layoutOrderRail = shell?.showOrderRail ?? showOrderRail;
  const panelRef = useRef<HTMLDivElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);
  const onStateChangeRef = useRef(onStateChange);
  onStateChangeRef.current = onStateChange;

  /** При открытии модалки — фокус и выделение цифры, чтобы сразу вводить новое значение. */
  useEffect(() => {
    if (editIndex == null) {
      return;
    }
    const timer = window.setTimeout(() => {
      const el = editInputRef.current;
      if (!el) {
        return;
      }
      el.focus();
      el.select();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [editIndex]);

  useEffect(() => {
    if (layout !== 'orderbook-tape') {
      return;
    }
    const parent = panelRef.current?.parentElement;
    if (!parent) return;

    const update = () => {
      const pane = resolveScalpingOrderbookPaneLayout({
        width: parent.clientWidth,
        height: parent.clientHeight,
        showClusterColumns: layoutClusterColumns,
        clusterColumnCount: layoutClusterColumnCount,
        showOrderRail: layoutOrderRail,
        showPositionBar,
      });
      setTapeLeftPx(pane.tapeLeft);
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(parent);
    return () => ro.disconnect();
  }, [
    layout,
    layoutClusterColumns,
    layoutClusterColumnCount,
    layoutOrderRail,
    showPositionBar,
  ]);

  const commitState = useCallback((next: QuickVolumeUiState) => {
    onStateChangeRef.current(next);
  }, []);

  const openEdit = (index: number) => {
    setEditIndex(index);
    setEditValue(String(state.slots[index] ?? ''));
  };

  const onSlotPointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
  };

  const onSlotClick = (index: number) => {
    commitState({ ...state, selectedIndex: index });
  };

  const onSlotDoubleClick = (index: number) => {
    openEdit(index);
  };

  const onEditSave = () => {
    if (editIndex == null) return;
    const n = Number(String(editValue).replace(',', '.'));
    if (!(Number.isFinite(n) && n > 0)) return;
    const slots = state.slots.slice();
    slots[editIndex] = Math.round(n * 1000) / 1000;
    commitState({
      slots,
      selectedIndex: editIndex,
    });
    setEditIndex(null);
  };

  const positionStyle =
    layout === 'orderbook-tape'
      ? { left: tapeLeftPx + 4, bottom: bottomOffsetPx }
      : { right: rightOffsetPx, bottom: bottomOffsetPx, left: 'auto' as const };

  const cryptoUnit: QuickVolumeCryptoUnit =
    state.cryptoUnit === 'coin' ? 'coin' : 'usdt';
  const unitLabel = cryptoUnit === 'coin' ? 'Coin' : 'USDT';
  const volumeTitle = showCryptoUnitToggle
    ? `Объём ${resolveQuickVolume(state)} ${unitLabel} · двойной клик — изменить`
    : `Объём ${resolveQuickVolume(state)} · двойной клик — изменить`;
  const editFieldLabel = showCryptoUnitToggle ? unitLabel : 'Лоты';

  return (
    <>
      <div
        ref={panelRef}
        className={cn('pointer-events-auto absolute z-10 flex flex-col gap-0.5', className)}
        style={positionStyle}
        onPointerDown={(e) => e.stopPropagation()}
        title={volumeTitle}
      >
        {leverage ? (
          <QuickVolumeLeverageSelect
            leverage={leverage}
            onPointerDown={onSlotPointerDown}
          />
        ) : null}
        {showCryptoUnitToggle ? (
          <button
            type="button"
            className={cn(
              'min-w-[2.75rem] cursor-pointer rounded-[3px] px-1.5 py-0.5 text-center text-[10px] font-semibold leading-tight tracking-wide',
              'bg-sky-500/15 text-sky-400 shadow-sm backdrop-blur-sm transition-colors',
              'border border-sky-500/50 hover:bg-sky-500/25 hover:text-sky-300',
            )}
            title={`Единица объёма: ${unitLabel}. Клик — переключить USDT / Coin`}
            aria-label={`Единица объёма ${unitLabel}, переключить`}
            onPointerDown={onSlotPointerDown}
            onClick={() => onCryptoUnitToggle?.()}
          >
            {unitLabel}
          </button>
        ) : null}
        {state.slots.map((value, index) => {
          const selected = index === state.selectedIndex;
          return (
            <button
              key={index}
              type="button"
              className={cn(
                'min-w-[2.75rem] cursor-pointer rounded-[3px] px-1.5 py-0.5 text-center font-mono text-[11px] leading-tight tabular-nums',
                'bg-muted/90 text-foreground shadow-sm backdrop-blur-sm transition-colors',
                'hover:bg-accent hover:text-accent-foreground',
                selected
                  ? 'border border-primary ring-1 ring-primary/40'
                  : 'border border-border/60 hover:border-border',
              )}
              onPointerDown={onSlotPointerDown}
              onClick={() => onSlotClick(index)}
              onDoubleClick={() => onSlotDoubleClick(index)}
            >
              {formatSlot(value)}
            </button>
          );
        })}
      </div>

      <Dialog
        open={editIndex != null}
        onOpenChange={(open) => {
          if (!open) setEditIndex(null);
        }}
      >
        <DialogContent className="sm:max-w-xs" showCloseButton>
          <DialogHeader>
            <DialogTitle>Объём ячейки</DialogTitle>
          </DialogHeader>
          <DialogBody className="space-y-3 px-4 py-3 sm:px-6">
            <div className="space-y-1.5">
              <Label htmlFor="quick-volume-edit">{editFieldLabel}</Label>
              <Input
                ref={editInputRef}
                id="quick-volume-edit"
                type="number"
                min={0.001}
                step="any"
                value={editValue}
                autoFocus
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setEditValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    onEditSave();
                  }
                }}
              />
            </div>
          </DialogBody>
          <DialogFooter className="gap-2 px-4 py-3 sm:px-6">
            <Button type="button" variant="outline" onClick={() => setEditIndex(null)}>
              Отмена
            </Button>
            <Button type="button" onClick={onEditSave}>
              Сохранить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

/**
 * Компактная подпись объёма.
 */
function formatSlot(value: number): string {
  if (!Number.isFinite(value)) return '—';
  if (Number.isInteger(value)) return String(value);
  return String(Math.round(value * 1000) / 1000);
}

function formatLeverageOption(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return Number.isInteger(value) ? `${value}x` : `${value}x`;
}

/** Компактный селект плеча над слотами объёма. */
function QuickVolumeLeverageSelect({
  leverage,
  onPointerDown,
}: {
  leverage: QuickVolumeLeverageProps;
  onPointerDown: (e: React.PointerEvent) => void;
}) {
  const { value, options, loading, disabled, onChange } = leverage;
  if (loading && options.length === 0) {
    return (
      <div
        className="flex min-w-[2.75rem] items-center justify-center rounded-[3px] border border-border/60 bg-muted/90 px-1.5 py-1"
        onPointerDown={onPointerDown}
        title="Загрузка плеча"
      >
        <Spinner className="size-3 text-muted-foreground" />
      </div>
    );
  }
  if (options.length === 0) {
    return null;
  }
  const selectValue = value != null ? String(value) : undefined;
  return (
    <Select
      value={selectValue}
      disabled={disabled || loading}
      onValueChange={(next) => {
        const parsed = Number(next);
        if (Number.isFinite(parsed) && parsed > 0) {
          onChange(parsed);
        }
      }}
    >
      <SelectTrigger
        size="xss"
        className="min-w-[2.75rem] border-border/60 bg-muted/90 px-1.5 font-mono text-[11px] tabular-nums shadow-sm backdrop-blur-sm"
        onPointerDown={onPointerDown}
        title="Плечо"
        aria-label="Плечо"
      >
        <SelectValue placeholder="—">
          {value != null ? formatLeverageOption(value) : '—'}
        </SelectValue>
      </SelectTrigger>
      <SelectContent className="max-h-56 min-w-[4.5rem]">
        {options.map((option) => (
          <SelectItem key={String(option)} value={String(option)} className="font-mono text-xs">
            {formatLeverageOption(option)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
