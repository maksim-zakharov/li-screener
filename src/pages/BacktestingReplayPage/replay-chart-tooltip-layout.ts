// @ts-nocheck
/** Предпочтительная вертикаль тултипа относительно якоря. */
export type ChartTooltipPreferredPlacement = 'above' | 'below';

/** Итоговый layout тултипа внутри wrap. */
export interface ChartTooltipLayout {
  /** left, px относительно wrap */
  left: number;
  /** top, px относительно wrap */
  top: number;
  /** CSS transform */
  transform: string;
}

/** Параметры расчёта позиции тултипа. */
export interface ResolveChartTooltipLayoutParams {
  /** X якоря */
  anchorX: number;
  /** Y якоря */
  anchorY: number;
  /** Предпочтительная сторона */
  preferred: ChartTooltipPreferredPlacement;
  /** Ширина тултипа */
  tipW: number;
  /** Высота тултипа */
  tipH: number;
  /** Ширина контейнера */
  wrapW: number;
  /** Высота контейнера */
  wrapH: number;
  /** Зазор от якоря */
  gap: number;
  /** Отступ от края wrap */
  pad?: number;
}

/**
 * Позиция тултипа: сначала preferred (above/below), при нехватке места —
 * другая вертикаль, иначе слева от якоря; всегда clamp внутри wrap.
 */
export function resolveChartTooltipLayout(
  params: ResolveChartTooltipLayoutParams,
): ChartTooltipLayout {
  const pad = params.pad ?? 8;
  const { anchorX, anchorY, preferred, tipW, tipH, wrapW, wrapH, gap } = params;
  const maxLeft = Math.max(pad, wrapW - pad - tipW);
  const maxTop = Math.max(pad, wrapH - pad - tipH);

  const fitsAbove = anchorY - gap - tipH >= pad;
  const fitsBelow = anchorY + gap + tipH <= wrapH - pad;
  const fitsLeft = anchorX - gap - tipW >= pad;

  const placeVertical = (side: 'above' | 'below'): ChartTooltipLayout => {
    const top =
      side === 'below'
        ? Math.min(Math.max(pad, anchorY + gap), maxTop)
        : Math.min(Math.max(pad, anchorY - gap - tipH), maxTop);
    const centerLeft = anchorX - tipW / 2;
    const left = Math.min(Math.max(pad, centerLeft), maxLeft);
    return { left, top, transform: 'none' };
  };

  const placeLeft = (): ChartTooltipLayout => {
    const left = Math.min(Math.max(pad, anchorX - gap - tipW), maxLeft);
    const top = Math.min(Math.max(pad, anchorY - tipH / 2), maxTop);
    return { left, top, transform: 'none' };
  };

  if (preferred === 'above') {
    if (fitsAbove) return placeVertical('above');
    if (fitsBelow) return placeVertical('below');
    if (fitsLeft) return placeLeft();
    return placeVertical('below');
  }

  if (fitsBelow) return placeVertical('below');
  if (fitsAbove) return placeVertical('above');
  if (fitsLeft) return placeLeft();
  return placeVertical('above');
}
