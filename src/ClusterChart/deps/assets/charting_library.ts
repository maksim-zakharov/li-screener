/** Заглушка TradingView types для кластер-графика. */
export type Mark = Record<string, unknown>;
export const ClearMarksMode = { BarMarks: 1, TimeScaleMarks: 2, All: 3 } as const;
