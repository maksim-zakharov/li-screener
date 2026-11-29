/** Заглушка replay API (история не подключена в li-screener). */
export interface ReplayTimelineEvent {
  kind: string
  trade?: { qty: number; side?: string }
}

export function replayEventTimeMs(_event: ReplayTimelineEvent): number {
  return 0
}