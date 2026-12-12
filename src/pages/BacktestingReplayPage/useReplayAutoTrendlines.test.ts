import {
  mapReplayAutoTrendlinesToDrawings,
  resolveReplayTrendlineAsOfSec,
  resolveReplayTrendlineRayToSec,
} from './useReplayAutoTrendlines';

const WEEK_TL_FLAGS = {
  showTaDayTrendlines: true,
  showTaWeekTrendlines: true,
  showTaTrendlineFakeouts: false,
  showTaDayLevels: false,
  showTaWeekLevels: false,
  showTaSrLevels: false,
  showTaRegression: false,
};

describe('useReplayAutoTrendlines helpers', () => {
  it('resolveReplayTrendlineAsOfSec режет playhead до минуты', () => {
    expect(resolveReplayTrendlineAsOfSec(0)).toBe(0);
    expect(resolveReplayTrendlineAsOfSec(1_700_000_123_000)).toBe(1_700_000_100);
  });

  it('resolveReplayTrendlineRayToSec выравнивает к шагу графика', () => {
    const playheadMs = 1_700_000_123_000;
    expect(resolveReplayTrendlineRayToSec(playheadMs, 300, 0)).toBe(1_700_000_100);
    expect(resolveReplayTrendlineRayToSec(0, 300, 42)).toBe(42);
  });

  it('mapReplayAutoTrendlinesToDrawings сохраняет якорь p2 и пишет rayTimeSec', () => {
    const lines = mapReplayAutoTrendlinesToDrawings(
      [
        {
          id: 'curr_week-high-tl',
          lineColor: 'var(--tmp-c084fc)',
          points: [
            { time: 1000, price: 12.65 },
            { time: 2000, price: 12.45 },
          ],
        },
      ],
      WEEK_TL_FLAGS,
      3000,
    );
    expect(lines).toHaveLength(1);
    expect(lines[0].time2).toBe(2000);
    expect(lines[0].price2).toBe(12.45);
    expect(lines[0].rayTimeSec).toBe(3000);
  });

  it('mapReplayAutoTrendlinesToDrawings не тянет луч дальше drawUntilSec (close-пробой)', () => {
    const lines = mapReplayAutoTrendlinesToDrawings(
      [
        {
          id: 'curr_week-high-tl',
          lineColor: 'var(--tmp-c084fc)',
          points: [
            { time: 1000, price: 12.65 },
            { time: 2000, price: 12.45 },
          ],
          drawUntilSec: 2500,
        },
      ],
      WEEK_TL_FLAGS,
      4000,
    );
    expect(lines[0].rayTimeSec).toBe(2500);
  });
});
