import { describe, expect, it } from 'vitest';
import {
  buildReplayTimelineMarkHits,
  hitReplayTimelineMark,
  hitReplayTimelineZone,
  resolveReplayTimelineCanvasLayout,
} from './replay-timeline-canvas';

describe('replay-timeline-canvas', () => {
  it('layout складывает overview + track + labels', () => {
    const layout = resolveReplayTimelineCanvasLayout(800);
    expect(layout.width).toBe(800);
    expect(layout.trackTop).toBeGreaterThan(layout.overviewHeight);
    expect(layout.height).toBe(layout.labelsTop + layout.labelsHeight);
    expect(layout.showOrderbookLane).toBe(true);
    expect(layout.overviewLaneHeight * 2 + layout.overviewLaneGap).toBe(layout.overviewHeight);
    expect(layout.trackLaneHeight * 2 + layout.trackLaneGap).toBe(layout.trackHeight);
  });

  it('layout без полосы стакана — одна дорожка', () => {
    const layout = resolveReplayTimelineCanvasLayout(800, { showOrderbookLane: false });
    expect(layout.showOrderbookLane).toBe(false);
    expect(layout.overviewHeight).toBe(layout.overviewLaneHeight);
    expect(layout.trackHeight).toBe(layout.trackLaneHeight);
    expect(layout.height).toBeLessThan(resolveReplayTimelineCanvasLayout(800).height);
  });

  it('hit-zone различает overview и track', () => {
    const layout = resolveReplayTimelineCanvasLayout(400);
    expect(hitReplayTimelineZone(layout, 2)).toBe('overview');
    expect(hitReplayTimelineZone(layout, layout.trackTop + 4)).toBe('track');
    expect(hitReplayTimelineZone(layout, layout.height + 10)).toBeNull();
  });

  it('hit по отсечке ловит ближайшую метку', () => {
    const from = new Date(2026, 8, 28, 10, 0, 0).getTime();
    const to = new Date(2026, 8, 28, 11, 0, 0).getTime();
    const marks = buildReplayTimelineMarkHits(from, to, 600);
    expect(marks.length).toBeGreaterThan(0);
    const target = marks[0];
    expect(hitReplayTimelineMark(marks, target.x + 2)).toBe(target.ms);
    expect(hitReplayTimelineMark(marks, target.x + 50)).toBeNull();
  });
});
