import { describe, expect, it } from 'vitest';
import {
  buildReplayTimelineHalfHourMarks,
  clampReplayTimelineView,
  followReplayTimelinePlayhead,
  panReplayTimelineView,
  zoomReplayTimelineView,
} from './replay-timeline-view';

const dayFrom = Date.parse('2026-09-27T00:00:00');
const dayTo = Date.parse('2026-09-28T00:00:00');

describe('replay-timeline-view', () => {
  it('clamp не выходит за день и не уже minSpan', () => {
    const clamped = clampReplayTimelineView(dayFrom - 1000, dayFrom + 1000, dayFrom, dayTo, 30_000);
    expect(clamped.fromMs).toBe(dayFrom);
    expect(clamped.toMs - clamped.fromMs).toBe(30_000);
  });

  it('zoom in сужает окно вокруг якоря', () => {
    const mid = dayFrom + 12 * 3600_000;
    const zoomed = zoomReplayTimelineView({
      viewFromMs: dayFrom,
      viewToMs: dayTo,
      dayFromMs: dayFrom,
      dayToMs: dayTo,
      anchorMs: mid,
      factor: 0.5,
    });
    expect(zoomed.toMs - zoomed.fromMs).toBeLessThan(dayTo - dayFrom);
    expect(mid).toBeGreaterThanOrEqual(zoomed.fromMs);
    expect(mid).toBeLessThanOrEqual(zoomed.toMs);
  });

  it('pan сдвигает окно без смены ширины', () => {
    const from = dayFrom + 3600_000;
    const to = from + 3600_000;
    const panned = panReplayTimelineView(from, to, dayFrom, dayTo, 600_000);
    expect(panned.toMs - panned.fromMs).toBe(to - from);
    expect(panned.fromMs).toBe(from + 600_000);
  });

  it('follow сдвигает окно когда playhead у края', () => {
    const from = dayFrom + 3600_000;
    const to = from + 600_000;
    const followed = followReplayTimelinePlayhead(from, to, dayFrom, dayTo, to + 10_000);
    expect(followed.toMs).toBeGreaterThan(to);
    expect(followed.toMs - followed.fromMs).toBe(to - from);
  });

  it('строит получасные отсечки в локальном времени', () => {
    const from = new Date(2026, 8, 28, 9, 10, 0).getTime();
    const to = new Date(2026, 8, 28, 11, 5, 0).getTime();
    const marks = buildReplayTimelineHalfHourMarks(from, to);
    expect(marks.map((m) => m.label)).toEqual(['09:30', '10:00', '10:30', '11:00']);
    expect(marks.every((m) => m.showLabel)).toBe(true);
  });

  it('на широком окне подписи только на целых часах', () => {
    const from = new Date(2026, 8, 28, 7, 0, 0).getTime();
    const to = new Date(2026, 8, 28, 16, 0, 0).getTime();
    const marks = buildReplayTimelineHalfHourMarks(from, to);
    expect(marks.length).toBeGreaterThan(10);
    expect(marks.filter((m) => m.label.endsWith(':30')).every((m) => !m.showLabel)).toBe(true);
    expect(marks.filter((m) => m.label.endsWith(':00')).every((m) => m.showLabel)).toBe(true);
  });
});
