// @ts-nocheck
import React, { useEffect, useState } from 'react';
import { Button } from '@max89701/react-bybit-uikit/button';
import { Checkbox } from '@max89701/react-bybit-uikit/checkbox';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '@max89701/react-bybit-uikit/input';
import { Label } from '@max89701/react-bybit-uikit/label';
import {
  DEFAULT_ROUND_LEVELS_SETTING,
  ROUND_LEVELS_COUNT_PRESETS,
  getRoundLevelsSetting,
  useRoundLevelsSettingsStore,
  type RoundLevelsSetting,
} from '../../components/round-levels-settings';
import { cn } from '../../lib/utils';

export interface ReplayRoundLevelsDialogProps {
  /** Открыта */
  open: boolean;
  /** Закрытие */
  onOpenChange: (open: boolean) => void;
  /** Тикер реплея */
  symbol: string;
}

/**
 * Модалка настроек круглых уровней: шаг и количество в каждую сторону.
 */
export const ReplayRoundLevelsDialog: React.FC<ReplayRoundLevelsDialogProps> = ({
  open,
  onOpenChange,
  symbol,
}) => {
  const byTicker = useRoundLevelsSettingsStore((state) => state.byTicker);
  const patchRoundLevels = useRoundLevelsSettingsStore((state) => state.patchRoundLevels);
  const setting = getRoundLevelsSetting(byTicker, symbol);

  const [enabled, setEnabled] = useState(setting.enabled);
  const [stepInput, setStepInput] = useState(String(setting.step));
  const [count, setCount] = useState(setting.count);

  useEffect(() => {
    if (!open) return;
    const next = getRoundLevelsSetting(
      useRoundLevelsSettingsStore.getState().byTicker,
      symbol,
    );
    setEnabled(next.enabled);
    setStepInput(String(next.step));
    setCount(next.count);
  }, [open, symbol]);

  const onSave = () => {
    if (!symbol.trim()) {
      onOpenChange(false);
      return;
    }
    const stepParsed = Number(stepInput.replace(',', '.'));
    const next: Partial<RoundLevelsSetting> = {
      enabled,
      step:
        Number.isFinite(stepParsed) && stepParsed > 0
          ? stepParsed
          : DEFAULT_ROUND_LEVELS_SETTING.step,
      count,
    };
    patchRoundLevels(symbol, next);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" showCloseButton>
        <DialogHeader>
          <DialogTitle>Уровни{symbol ? ` · ${symbol}` : ''}</DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-4 px-4 py-3 sm:px-6">
          <div className="flex items-start gap-2">
            <Checkbox
              id="replay-round-levels-enabled"
              checked={enabled}
              onCheckedChange={(checked) => setEnabled(checked === true)}
            />
            <div className="grid gap-1 leading-none">
              <Label htmlFor="replay-round-levels-enabled" className="cursor-pointer font-medium">
                Показывать круглые уровни
              </Label>
              <p className="text-xs text-muted-foreground">
                Горизонтали с заданным шагом от текущей цены (ближайший круглый ± N).
              </p>
            </div>
          </div>

          <div className={cn('space-y-3', !enabled && 'pointer-events-none opacity-50')}>
            <div className="space-y-1.5">
              <Label htmlFor="replay-round-levels-step">Шаг уровня</Label>
              <Input
                id="replay-round-levels-step"
                type="number"
                min={0.00001}
                step="any"
                value={stepInput}
                disabled={!enabled}
                onChange={(e) => setStepInput(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label id="replay-round-levels-count-label">Уровней в каждую сторону</Label>
              <div
                className="flex w-full overflow-hidden rounded-md border border-border bg-muted/40"
                role="group"
                aria-labelledby="replay-round-levels-count-label"
              >
                {ROUND_LEVELS_COUNT_PRESETS.map((preset) => {
                  const selected = count === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      title={`${preset}`}
                      aria-pressed={selected}
                      disabled={!enabled}
                      className={cn(
                        'flex h-9 min-w-0 flex-1 items-center justify-center text-sm tabular-nums transition-colors',
                        'border-r border-border last:border-r-0',
                        selected
                          ? 'bg-background font-medium text-foreground shadow-sm'
                          : 'text-muted-foreground hover:bg-background/60 hover:text-foreground',
                      )}
                      onClick={() => setCount(preset)}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Например шаг 1 и 3 уровня: ближайший к цене + 3 выше и 3 ниже (всего 7 линий).
          </p>
        </DialogBody>
        <DialogFooter className="gap-2 px-4 py-3 sm:px-6">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button type="button" onClick={onSave}>
            Сохранить
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
