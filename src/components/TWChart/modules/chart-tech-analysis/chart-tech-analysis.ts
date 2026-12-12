// @ts-nocheck
/**
 * Теханализ на графике (галочки в «Отображение»): фильтр оверлеев Test3.
 */

/** Флаги секции «Теханализ». */
export interface ChartTechAnalysisFlags {
  /** Swing-наклонки prev_day / curr_day. */
  showTaDayTrendlines: boolean;
  /** Swing-наклонки curr_week. */
  showTaWeekTrendlines: boolean;
  /**
   * Маркеры ложного пробоя включённых наклонок
   * (тень за линией, закрытие вернулось).
   */
  showTaTrendlineFakeouts: boolean;
  /** Горизонтали PDH/PDL/CDH/CDL. */
  showTaDayLevels: boolean;
  /** Горизонтали WH/WL. */
  showTaWeekLevels: boolean;
  /** Support / Resistance. */
  showTaSrLevels: boolean;
  /** Линия регрессии. */
  showTaRegression: boolean;
}

/** Классификация id оверлея Test3. */
export type ChartTechAnalysisKind =
  | 'day-tl'
  | 'week-tl'
  | 'day-level'
  | 'week-level'
  | 'sr'
  | 'regression'
  | 'unknown';

/**
 * Есть ли хотя бы одна включённая опция теханализа.
 */
export function isAnyTechAnalysisEnabled(flags: ChartTechAnalysisFlags): boolean {
  return (
    flags.showTaDayTrendlines ||
    flags.showTaWeekTrendlines ||
    flags.showTaTrendlineFakeouts ||
    flags.showTaDayLevels ||
    flags.showTaWeekLevels ||
    flags.showTaSrLevels ||
    flags.showTaRegression
  );
}

/**
 * Можно ли показывать ложные пробои: нужна хотя бы одна галочка наклонок.
 */
export function canShowTrendlineFakeouts(flags: ChartTechAnalysisFlags): boolean {
  return flags.showTaDayTrendlines || flags.showTaWeekTrendlines;
}

/**
 * Фильтрует маркеры ложных пробоев по галочкам наклонок и FK.
 */
export function filterTrendlineFakeoutsByFlags<T extends { trendlineId: string }>(
  fakeouts: readonly T[] | undefined,
  flags: ChartTechAnalysisFlags,
): T[] {
  if (!flags.showTaTrendlineFakeouts || !fakeouts?.length) {
    return [];
  }
  return fakeouts.filter((item) =>
    isTechAnalysisKindEnabled(classifyTechAnalysisOverlayId(item.trendlineId), flags),
  );
}

/**
 * Классифицирует id луча / бейджа / наклонки из buildChartLevels / хука.
 */
export function classifyTechAnalysisOverlayId(id: string): ChartTechAnalysisKind {
  const key = String(id || '').trim();
  if (!key) return 'unknown';
  if (key === 'mid-regression') return 'regression';
  if (key.endsWith('-high-tl') || key.endsWith('-low-tl')) {
    return key.startsWith('curr_week') || key.startsWith('prev_week') ? 'week-tl' : 'day-tl';
  }
  if (key.startsWith('sr-')) return 'sr';
  if (key.startsWith('curr_week') || key.startsWith('prev_week')) return 'week-level';
  if (key.startsWith('prev_day') || key.startsWith('curr_day')) return 'day-level';
  return 'unknown';
}

/**
 * Разрешён ли kind при текущих флагах.
 */
export function isTechAnalysisKindEnabled(
  kind: ChartTechAnalysisKind,
  flags: ChartTechAnalysisFlags,
): boolean {
  switch (kind) {
    case 'day-tl':
      return flags.showTaDayTrendlines;
    case 'week-tl':
      return flags.showTaWeekTrendlines;
    case 'day-level':
      return flags.showTaDayLevels;
    case 'week-level':
      return flags.showTaWeekLevels;
    case 'sr':
      return flags.showTaSrLevels;
    case 'regression':
      return flags.showTaRegression;
    default:
      return false;
  }
}

/**
 * Фильтрует оверлеи (trendline / position) по галочкам теханализа.
 */
export function filterTechAnalysisOverlaysById<T extends { id?: string }>(
  overlays: readonly T[] | undefined,
  flags: ChartTechAnalysisFlags,
): T[] {
  if (!overlays?.length) return [];
  return overlays.filter((item) =>
    isTechAnalysisKindEnabled(classifyTechAnalysisOverlayId(item.id ?? ''), flags),
  );
}
