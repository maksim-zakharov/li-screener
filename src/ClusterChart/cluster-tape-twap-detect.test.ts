import { describe, expect, it } from 'vitest';
import {
  detectClusterChartTwapPatterns,
  detectClusterChartTwapPatternsLegacy,
} from './cluster-chart-twap';
import {
  ClusterTapeTwapDetector,
  detectClusterTapeTwapPatterns,
} from './cluster-tape-twap-detect';
import type { ClusterChartTrade } from './cluster-chart-types';

function trade(
  timeMs: number,
  qty: number,
  side: 'buy' | 'sell',
  price = 12.3,
): ClusterChartTrade {
  return {
    id: `${timeMs}-${qty}-${side}`,
    timeMs,
    price,
    qty,
    quoteQty: qty * price,
    side,
  };
}

function series(
  startMs: number,
  intervalMs: number,
  count: number,
  qty: number,
  side: 'buy' | 'sell' = 'buy',
): ClusterChartTrade[] {
  return Array.from({ length: count }, (_, i) => trade(startMs + i * intervalMs, qty, side));
}

describe('cluster-tape-twap-detect', () => {
  it('два принта дают черновик, третий подтверждает', () => {
    const draft = detectClusterTapeTwapPatterns(series(1_000_000, 1_000, 2, 250), 1_001_500);
    expect(draft).toHaveLength(1);
    expect(draft[0]!.count).toBe(2);
    expect(detectClusterTapeTwapPatterns(series(1_000_000, 1_000, 2, 250), 1_003_000)).toEqual([]);
    const confirmed = detectClusterTapeTwapPatterns(series(1_000_000, 1_000, 3, 250), 1_003_000);
    expect(confirmed).toHaveLength(1);
    expect(confirmed[0]!.count).toBe(3);
  });

  it('ловит робота с третьего принта и ровным шагом 1 с', () => {
    const trades = series(1_000_000, 1_000, 5, 250);
    const patterns = detectClusterTapeTwapPatterns(trades, 1_000_000 + 5_000);
    expect(patterns).toHaveLength(1);
    expect(patterns[0]).toMatchObject({
      volume: 250,
      side: 'buy',
      count: 5,
    });
    expect(patterns[0]!.intervalMs).toBeGreaterThanOrEqual(990);
    expect(patterns[0]!.intervalMs).toBeLessThanOrEqual(1_010);
  });

  it('не стартует робота при шаге быстрее 0,5 с', () => {
    const trades = series(1_000_000, 300, 6, 250);
    expect(detectClusterTapeTwapPatterns(trades, 1_002_000)).toEqual([]);
  });

  it('стартует робота, если два интервала разошлись на 50 мс', () => {
    const trades = [
      trade(1_000_000, 250, 'buy'),
      trade(1_001_000, 250, 'buy'),
      trade(1_002_050, 250, 'buy'),
    ];
    const patterns = detectClusterTapeTwapPatterns(trades, 1_003_000);
    expect(patterns).toHaveLength(1);
    expect(patterns[0]!.startTime).toBe(1_000_000);
    expect(patterns[0]!.count).toBe(3);
  });

  it('не стартует робота, если два интервала разошлись сильнее 100 мс', () => {
    const trades = [
      trade(1_000_000, 250, 'buy'),
      trade(1_001_000, 250, 'buy'),
      trade(1_002_150, 250, 'buy'),
    ];
    const patterns = detectClusterTapeTwapPatterns(trades, 1_003_000);
    expect(patterns.every((p) => p.count < 3)).toBe(true);
  });

  it('после захвата не сбивается чужим принтом того же лота', () => {
    const trades = [
      ...series(1_000_000, 1_000, 3, 250),
      trade(1_002_400, 250, 'buy'),
      trade(1_003_000, 250, 'buy'),
    ];
    const patterns = detectClusterTapeTwapPatterns(trades, 1_004_000);
    expect(patterns).toHaveLength(1);
    expect(patterns[0]!.count).toBe(4);
    expect(patterns[0]!.lastTime).toBe(1_003_000);
  });

  it('узнаёт робота, если клип склеился с чужой сделкой в ту же миллисекунду', () => {
    const trades = [
      ...series(1_000_000, 1_000, 3, 100),
      trade(1_003_000, 100, 'buy', 12.3),
      trade(1_003_000, 4, 'buy', 12.31),
    ];
    const patterns = detectClusterTapeTwapPatterns(trades, 1_004_000);
    expect(patterns.some((p) => p.volume === 100 && p.count >= 4)).toBe(true);
  });

  it('detectClusterChartTwapPatterns использует Lua-детектор, legacy остаётся старым', () => {
    const even = series(1_000_000, 1_000, 3, 250);
    const lua = detectClusterChartTwapPatterns(even);
    expect(lua).toHaveLength(1);
    expect(lua[0]!.count).toBe(3);

    const jittered = [
      trade(1_000_000, 250, 'buy'),
      trade(1_001_000, 250, 'buy'),
      trade(1_002_150, 250, 'buy'),
    ];
    expect(detectClusterChartTwapPatterns(jittered).every((p) => p.count < 3)).toBe(true);
    expect(detectClusterChartTwapPatternsLegacy(jittered).length).toBeGreaterThan(0);
  });

  it('инкрементальный live-append даёт те же паттерны, что полный проход', () => {
    const trades = series(1_000_000, 1_000, 5, 250);
    const detector = new ClusterTapeTwapDetector();
    detector.sync(trades.slice(0, 2));
    detector.sync(trades);
    expect(detector.snapshot(1_005_000)).toEqual(detectClusterTapeTwapPatterns(trades, 1_005_000));
  });

  it('не рвёт склейку той же миллисекунды между кадрами live', () => {
    const first = [
      ...series(1_000_000, 1_000, 3, 100),
      trade(1_003_000, 100, 'buy', 12.3),
    ];
    const all = [...first, trade(1_003_000, 4, 'buy', 12.31)];
    const detector = new ClusterTapeTwapDetector();
    detector.sync(first);
    detector.snapshot(1_003_001);
    detector.sync(all);
    const live = detector.snapshot(1_004_000);
    const batch = detectClusterTapeTwapPatterns(all, 1_004_000);
    expect(live).toEqual(batch);
    expect(live.some((p) => p.volume === 100 && p.count >= 4)).toBe(true);
  });

  it('после prepend старых сделок пересобирает день как batch', () => {
    const recent = series(1_003_000, 1_000, 3, 250);
    const full = [...series(1_000_000, 1_000, 3, 250), ...recent];
    const detector = new ClusterTapeTwapDetector();
    detector.sync(recent);
    detector.sync(full);
    expect(detector.snapshot(1_006_000)).toEqual(detectClusterTapeTwapPatterns(full, 1_006_000));
  });

  it('отдаёт одну строку таблицы на робота, не на удар', () => {
    const trades = series(1_000_000, 1_000, 5, 250);
    const detector = new ClusterTapeTwapDetector();
    detector.sync(trades);
    const rows = detector.snapshotTapeRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      timeMs: 1_000_000,
      lastTimeMs: 1_004_000,
      qty: 250,
      side: 'buy',
      hits: 5,
    });
    expect(rows[0]!.stepSec).toBeGreaterThanOrEqual(0.99);
    expect(rows[0]!.stepSec).toBeLessThanOrEqual(1.01);
  });

  it('ставит разных роботов в отдельные строки таблицы', () => {
    const detector = new ClusterTapeTwapDetector();
    detector.sync([...series(1_000_000, 1_000, 4, 250), ...series(1_000_200, 1_000, 4, 180)]);
    const rows = detector.snapshotTapeRows();
    expect(rows.map((row) => row.qty).sort((a, b) => a - b)).toEqual([180, 250]);
    expect(new Set(rows.map((row) => row.seriesId)).size).toBe(2);
  });

  it('не дублирует одностороннего робота by-side и any-side сериями', () => {
    const detector = new ClusterTapeTwapDetector();
    detector.sync(series(1_000_000, 1_000, 6, 250));
    const rows = detector.snapshotTapeRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.qty).toBe(250);
  });

  it('не показывает две строки, если any-side подобрал лишний удар того же лота', () => {
    const trades = [
      ...series(1_000_000, 1_000, 6, 100, 'buy'),
      trade(1_006_000, 100, 'sell'),
    ];
    const detector = new ClusterTapeTwapDetector();
    detector.sync(trades);
    const rows = detector.snapshotTapeRows().filter((row) => row.qty === 100);
    expect(rows).toHaveLength(1);
  });

  it('чередование сторон одного лота остаётся одним роботом', () => {
    const trades = [
      trade(1_000_000, 80, 'buy'),
      trade(1_001_000, 80, 'sell'),
      trade(1_002_000, 80, 'buy'),
      trade(1_003_000, 80, 'sell'),
      trade(1_004_000, 80, 'buy'),
      trade(1_005_000, 80, 'sell'),
    ];
    const detector = new ClusterTapeTwapDetector();
    detector.sync(trades);
    const rows = detector.snapshotTapeRows().filter((row) => row.qty === 80);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.hits).toBeGreaterThanOrEqual(3);
  });
});
