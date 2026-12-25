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
import { Label } from '@max89701/react-bybit-uikit/label';
import {
  getChartTechAnalysisSetting,
  useChartTechAnalysisSettingsStore,
} from '../../components/TWChart/modules/chart-tech-analysis-settings/chart-tech-analysis-settings';
import type { ChartTechAnalysisFlags } from '../../components/TWChart/modules/chart-tech-analysis/chart-tech-analysis';

export interface ReplayTrendlinesDialogProps {
  /** Открыта */
  open: boolean;
  /** Закрытие */
  onOpenChange: (open: boolean) => void;
  /** Тикер реплея */
  symbol: string;
}

/**
 * Модалка авто-наклонок (как теханализ на TradingView / Test3).
 */
export const ReplayTrendlinesDialog: React.FC<ReplayTrendlinesDialogProps> = ({
  open,
  onOpenChange,
  symbol,
}) => {
  const byTicker = useChartTechAnalysisSettingsStore((state) => state.byTicker);
  const legacySeed = useChartTechAnalysisSettingsStore((state) => state.legacySeed);
  const patchTechAnalysisSetting = useChartTechAnalysisSettingsStore(
    (state) => state.patchTechAnalysisSetting,
  );
  const setting = getChartTechAnalysisSetting(byTicker, symbol, legacySeed);

  const [dayTl, setDayTl] = useState(setting.showTaDayTrendlines);
  const [weekTl, setWeekTl] = useState(setting.showTaWeekTrendlines);
  const [regression, setRegression] = useState(setting.showTaRegression);

  useEffect(() => {
    if (!open) return;
    const next = getChartTechAnalysisSetting(
      useChartTechAnalysisSettingsStore.getState().byTicker,
      symbol,
      useChartTechAnalysisSettingsStore.getState().legacySeed,
    );
    setDayTl(next.showTaDayTrendlines);
    setWeekTl(next.showTaWeekTrendlines);
    setRegression(next.showTaRegression);
  }, [open, symbol]);

  const onSave = () => {
    if (!symbol.trim()) {
      onOpenChange(false);
      return;
    }
    const next: Partial<ChartTechAnalysisFlags> = {
      showTaDayTrendlines: dayTl,
      showTaWeekTrendlines: weekTl,
      showTaRegression: regression,
      ...(!dayTl && !weekTl ? { showTaTrendlineFakeouts: false } : {}),
    };
    patchTechAnalysisSetting(symbol, next);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" showCloseButton>
        <DialogHeader>
          <DialogTitle>Наклонки{symbol ? ` · ${symbol}` : ''}</DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-4 px-4 py-3 sm:px-6">
          <p className="text-xs text-muted-foreground">
            Автоматические swing-наклонки как на графике TradingView (теханализ Test3). Рисовать
            вручную не нужно.
          </p>

          <div className="flex items-start gap-2">
            <Checkbox
              id="replay-ta-day-tl"
              checked={dayTl}
              onCheckedChange={(checked) => setDayTl(checked === true)}
            />
            <div className="grid gap-1 leading-none">
              <Label htmlFor="replay-ta-day-tl" className="cursor-pointer font-medium">
                Наклонки за день
              </Label>
              <p className="text-xs text-muted-foreground">
                Span внутри дня: ближняя + дальняя непробитая LH/HL (без мин. зазора).
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2">
            <Checkbox
              id="replay-ta-week-tl"
              checked={weekTl}
              onCheckedChange={(checked) => setWeekTl(checked === true)}
            />
            <div className="grid gap-1 leading-none">
              <Label htmlFor="replay-ta-week-tl" className="cursor-pointer font-medium">
                Наклонки за неделю
              </Label>
              <p className="text-xs text-muted-foreground">
                Span за текущую и предыдущую ISO-неделю: ближняя + дальняя непробитая LH/HL.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2">
            <Checkbox
              id="replay-ta-regression"
              checked={regression}
              onCheckedChange={(checked) => setRegression(checked === true)}
            />
            <div className="grid gap-1 leading-none">
              <Label htmlFor="replay-ta-regression" className="cursor-pointer font-medium">
                Линия регрессии
              </Label>
              <p className="text-xs text-muted-foreground">Средняя линия тренда по 15m.</p>
            </div>
          </div>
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
