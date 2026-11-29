import React from 'react';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';

export interface CanvasChartLoadingOverlayProps {
  /** Подпись под спиннером (пусто — только спиннер) */
  label?: string;
  /** Полупрозрачный фон поверх графика (по умолчанию да) */
  dimmed?: boolean;
  /** className контейнера */
  className?: string;
}

/**
 * Центрированный оверлей загрузки / догрузки канвас-графика.
 */
export const CanvasChartLoadingOverlay: React.FC<CanvasChartLoadingOverlayProps> = ({
  label = 'Догрузка…',
  dimmed = true,
  className,
}) => {
  return (
    <div
      className={cn(
        'pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-2',
        dimmed && 'bg-background/50',
        className,
      )}
      role="status"
      aria-live="polite"
      aria-label={label || 'Loading'}
    >
      <Spinner className="size-7 text-muted-foreground" />
      {label ? (
        <span className="text-[11px] text-muted-foreground">{label}</span>
      ) : null}
    </div>
  );
};
