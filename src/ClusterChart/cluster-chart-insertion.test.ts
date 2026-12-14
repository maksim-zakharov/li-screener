import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildClusterChartInsertionBursts,
  buildClusterChartInsertionLegs,
  buildClusterChartInsertionMarkers,
  collectClusterChartInsertionLevels,
  filterIcebergLevelsOutsideInsertions,
  isClusterChartCnyRoundPrice,
  nearestClusterChartCnyRoundPrice,
  pickClusterChartInsertionStopPrice,
  resolveClusterChartInsertionSweepSide,
  type ClusterChartInsertionLeg,
} from './cluster-chart-insertion';
import {
  isMoexSiFutureTapeSymbol,
  usesMoexTapeIceDetection,
} from '@/ClusterChart/deps/ScalpingMoex/detection/moex-tape-ice-detection';
import {
  collectClusterChartMarketIceLevels,
  mapClusterChartMarketIceToIcebergLevels,
  mergeClusterChartTradeAndIceMarkers,
} from './cluster-chart-market-ice';
import type { ClusterChartTrade } from './cluster-chart-types';

const DAY_FIXTURE =
  'C:/Users/Lenovo-Max89701/.cursor/projects/d-Projects-smartmoney-client/agent-tools/cnyrub-tom-2026-12-11-trades.json';

const SI_WINDOW_FIXTURE =
  'D:/Projects/li-screener/src/ClusterChart/fixtures/si-12.26-2026-12-11-173452-window.json';

/** Локальный якорь SI: 17:34:52 UTC+5 = 12:34:52 UTC. */
const SI_KNOWN_MS = Date.parse('2026-12-11T12:34:52.000Z');

/** Локальный якорь: 19:45:51 UTC+5 = 14:45:51 UTC. */
const KNOWN_MS_A = Date.parse('2026-12-11T14:45:51.000Z');
/** Локальный якорь: 19:46:25 UTC+5 = 14:46:25 UTC. */
const KNOWN_MS_B = Date.parse('2026-12-11T14:46:25.000Z');
/** Локальный якорь: 19:50:38 UTC+5 = 14:50:38 UTC. */
const KNOWN_MS_C = Date.parse('2026-12-11T14:50:38.000Z');
/** Локальный якорь: 19:54:03 UTC+5 = 14:54:03 UTC. */
const KNOWN_MS_D = Date.parse('2026-12-11T14:54:03.000Z');

function makeLeg(
  partial: Partial<ClusterChartInsertionLeg> &
    Pick<ClusterChartInsertionLeg, 'side' | 'qty' | 'minPrice' | 'maxPrice' | 'startMs' | 'endMs'>,
): ClusterChartInsertionLeg {
  return {
    count: partial.count ?? 1,
    qtyByPrice: partial.qtyByPrice ?? new Map(),
    ...partial,
  };
}

describe('isClusterChartCnyRoundPrice', () => {
  it('ловит .40 / .405 / .41', () => {
    expect(isClusterChartCnyRoundPrice(12.4)).toBe(true);
    expect(isClusterChartCnyRoundPrice(12.405)).toBe(true);
    expect(isClusterChartCnyRoundPrice(12.41)).toBe(true);
    expect(isClusterChartCnyRoundPrice(12.411)).toBe(false);
  });
});

describe('pickClusterChartInsertionStopPrice', () => {
  it('берёт круглую с макс. объёмом ответа', () => {
    const response = makeLeg({
      side: 'buy',
      qty: 11_000,
      minPrice: 12.406,
      maxPrice: 12.41,
      startMs: 1,
      endMs: 2,
      qtyByPrice: new Map([
        ['12.4060000000', 2000],
        ['12.4100000000', 7800],
        ['12.4090000000', 1200],
      ]),
    });
    const stop = pickClusterChartInsertionStopPrice(response, 12.405, 12.4185);
    expect(stop?.price).toBe(12.41);
    expect(stop?.volume).toBe(7800);
    expect(stop?.isRound).toBe(true);
  });

  it('мягкий круглый: POC 12.3975 рядом с 12.40 — stop остаётся POC', () => {
    expect(nearestClusterChartCnyRoundPrice(12.3975)).toBeCloseTo(12.4, 6);
    const response = makeLeg({
      side: 'buy',
      qty: 5_000,
      minPrice: 12.397,
      maxPrice: 12.3975,
      startMs: 1,
      endMs: 2,
      qtyByPrice: new Map([
        ['12.3975000000', 4093],
        ['12.3970000000', 620],
      ]),
    });
    const stop = pickClusterChartInsertionStopPrice(response, 12.3945, 12.4025);
    expect(stop?.price).toBeCloseTo(12.3975, 6);
    expect(stop?.isRound).toBe(true);
    expect(stop!.volume).toBe(4093);
  });
});

describe('collectClusterChartInsertionLevels (synthetic)', () => {
  it('ловит sell→buy вставку на 12.41', () => {
    const t0 = 1_700_000_000_000;
    const trades: ClusterChartTrade[] = [];
    // Зонд buy (не обязателен)
    trades.push({ timeMs: t0, price: 12.418, qty: 200, quoteQty: 0, side: 'buy' });
    // Прострел sell через 12.41
    for (let i = 0; i < 40; i++) {
      const price = Number((12.4185 - i * 0.0005).toFixed(4));
      trades.push({
        timeMs: t0 + 800,
        price,
        qty: 900,
        quoteQty: 900 * price,
        side: 'sell',
      });
    }
    // Ответ buy в 12.41
    trades.push({
      timeMs: t0 + 800,
      price: 12.41,
      qty: 7800,
      quoteQty: 7800 * 12.41,
      side: 'buy',
    });
    trades.push({
      timeMs: t0 + 850,
      price: 12.41,
      qty: 3200,
      quoteQty: 3200 * 12.41,
      side: 'buy',
    });

    const hits = collectClusterChartInsertionLevels('CNYRUB_TOM', trades, {
      softIceMin: 0,
    });
    expect(hits.length).toBeGreaterThanOrEqual(1);
    const hit = hits.find((h) => Math.abs(h.stopPrice - 12.41) < 1e-9);
    expect(hit).toBeTruthy();
    expect(hit?.kind).toBe('sell-then-buy');
    expect(hit?.iceSide).toBe('ask');
    expect(hit?.isRound).toBe(true);
    expect(hit!.burstVolume).toBeGreaterThanOrEqual(8_000);
    expect(hit!.sweepVolume).toBeGreaterThanOrEqual(10_000);
    expect(hit!.responseVolume).toBeGreaterThanOrEqual(3_000);
    expect(hit!.concentration).toBeGreaterThanOrEqual(0.4);
  });

  it('не ловит вспышку ниже 8k суммарно за 200мс', () => {
    const t0 = 1_700_000_100_000;
    const trades: ClusterChartTrade[] = [
      { timeMs: t0, price: 12.41, qty: 3_000, quoteQty: 0, side: 'sell' },
      { timeMs: t0 + 50, price: 12.405, qty: 2_500, quoteQty: 0, side: 'sell' },
      { timeMs: t0 + 80, price: 12.41, qty: 2_000, quoteQty: 0, side: 'buy' },
    ];
    const hits = collectClusterChartInsertionLevels('CNYRUB_TOM', trades, { softIceMin: 0 });
    expect(hits).toHaveLength(0);
  });
});

describe('CNYRUB_TOM 2026-12-11 day run', () => {
  it('insertion + market-ice по дню, известный кейс 19:45:51', () => {
    if (!existsSync(DAY_FIXTURE)) {
      console.warn('skip day fixture', DAY_FIXTURE);
      return;
    }
    const trades = JSON.parse(readFileSync(DAY_FIXTURE, 'utf8')) as ClusterChartTrade[];
    expect(trades.length).toBeGreaterThan(10_000);

    const insertions = collectClusterChartInsertionLevels('CNYRUB_TOM', trades);
    const marketIce = collectClusterChartMarketIceLevels('CNYRUB_TOM', trades);

    const near = (ms: number) =>
      insertions.filter((h) => Math.abs(h.fromMs - ms) < 2_500 || Math.abs(h.toMs - ms) < 2_500);

    const nearA = near(KNOWN_MS_A);
    const nearB = near(KNOWN_MS_B);
    const nearC = near(KNOWN_MS_C);
    const nearD = near(KNOWN_MS_D);

    const brief = (h: (typeof insertions)[number]) => ({
      kind: h.kind,
      stop: h.stopPrice,
      burst: Math.round(h.burstVolume),
      sweep: Math.round(h.sweepVolume),
      response: Math.round(h.responseVolume),
      stopVol: Math.round(h.stopVolume),
      conc: Number(h.concentration.toFixed(2)),
      t: new Date(h.fromMs).toISOString(),
      range: `${h.sweepMinPrice}–${h.sweepMaxPrice}`,
    });

    // eslint-disable-next-line no-console
    console.log(
      JSON.stringify(
        {
          trades: trades.length,
          insertions: insertions.length,
          marketIce: marketIce.length,
          knownA: nearA.map(brief),
          knownB: nearB.map(brief),
          knownC: nearC.map(brief),
          knownD: nearD.map(brief),
          topInsertions: insertions
            .slice()
            .sort((a, b) => b.burstVolume - a.burstVolume)
            .slice(0, 15)
            .map((h) => ({
              kind: h.kind,
              stop: h.stopPrice,
              burst: Math.round(h.burstVolume),
              sweep: Math.round(h.sweepVolume),
              response: Math.round(h.responseVolume),
              conc: Number(h.concentration.toFixed(2)),
              t: new Date(h.fromMs).toISOString(),
            })),
        },
        null,
        2,
      ),
    );

    expect(nearA.length).toBeGreaterThanOrEqual(1);
    const hitA = nearA.find((h) => Math.abs(h.stopPrice - 12.41) < 1e-9);
    expect(hitA).toBeTruthy();
    expect(hitA?.kind).toBe('sell-then-buy');
    expect(hitA!.burstVolume).toBeGreaterThan(8_000);
    expect(hitA!.sweepVolume).toBeGreaterThan(20_000);

    expect(nearB.length).toBeGreaterThanOrEqual(1);
    const hitB = nearB.find((h) => Math.abs(h.stopPrice - 12.3975) < 1e-9);
    expect(hitB).toBeTruthy();
    expect(hitB?.kind).toBe('sell-then-buy');
    expect(hitB!.burstVolume).toBeGreaterThan(8_000);

    expect(nearC.length).toBeGreaterThanOrEqual(1);
    const hitC = nearC[0];
    expect(hitC).toBeTruthy();
    expect(hitC?.kind).toBe('sell-then-buy');
    expect(hitC!.burstVolume).toBeGreaterThanOrEqual(8_000);
    // POC ответа (мягкий круглый рядом с 12.390 / 12.395)
    expect(hitC!.stopPrice).toBeCloseTo(12.3925, 6);

    expect(nearD.length).toBeGreaterThanOrEqual(1);
    const hitD = nearD.find((h) => Math.abs(h.stopPrice - 12.375) < 1e-9);
    expect(hitD).toBeTruthy();
    expect(hitD?.kind).toBe('sell-then-buy');
    expect(hitD!.burstVolume).toBeGreaterThan(8_000);
    expect(hitD!.sweepVolume).toBeGreaterThan(15_000);

    // 19:54:03 — market-ice на той же цене не должен дублировать вставку.
    const marketMapped = mapClusterChartMarketIceToIcebergLevels(marketIce);
    const rawIceAtD = marketMapped.filter(
      (l) =>
        Math.abs(l.price - 12.375) < 0.0025 &&
        l.fromMs != null &&
        Math.abs(l.fromMs - KNOWN_MS_D) < 5_000,
    );
    expect(rawIceAtD.length).toBeGreaterThan(0);
    const withoutInsertions = filterIcebergLevelsOutsideInsertions(marketMapped, insertions, {
      priceEps: 0.0025,
    });
    expect(
      withoutInsertions.filter(
        (l) =>
          Math.abs(l.price - 12.375) < 0.0025 &&
          l.fromMs != null &&
          Math.abs(l.fromMs - KNOWN_MS_D) < 5_000,
      ),
    ).toHaveLength(0);

    const insertionMarkers = buildClusterChartInsertionMarkers([hitD!]);
    const marketMarkers = rawIceAtD.map((l) => ({
      time: (l.fromMs ?? KNOWN_MS_D) / 1000,
      price: l.price,
      position: 'aboveBar' as const,
      letter: 'A' as const,
      fillColor: '#0ea5e9',
      textColor: '#fff',
      source: 'largeTrade' as const,
      hits: [
        {
          timeMs: l.fromMs ?? KNOWN_MS_D,
          volume: l.volume ?? 0,
          side: 'sell' as const,
          minPrice: l.price,
          maxPrice: l.price,
        },
      ],
    }));
    const merged = mergeClusterChartTradeAndIceMarkers(
      [],
      [...marketMarkers, ...insertionMarkers],
      1_000,
      0.0025,
    );
    const nearDMerged = merged.filter(
      (m) =>
        Math.abs(m.price - 12.375) < 0.0025 &&
        Math.abs((m.hits[0]?.timeMs ?? m.time * 1000) - KNOWN_MS_D) < 5_000,
    );
    expect(nearDMerged.every((m) => m.letter === 'I')).toBe(true);
    expect(nearDMerged.some((m) => m.letter === 'I')).toBe(true);
  });
});

describe('filterIcebergLevelsOutsideInsertions', () => {
  it('убирает market-айс под вставкой на той же цене', () => {
    const insertions = [
      {
        stopPrice: 12.375,
        iceSide: 'ask' as const,
        fromMs: 1_000,
        toMs: 3_000,
      },
    ];
    const levels = [
      {
        price: 12.375,
        volume: 20_000,
        side: 'ask' as const,
        source: 'market' as const,
        fromMs: 1_200,
        toMs: 2_500,
      },
      {
        price: 12.4,
        volume: 10_000,
        side: 'ask' as const,
        source: 'market' as const,
        fromMs: 1_200,
        toMs: 2_500,
      },
      {
        price: 12.375,
        volume: 15_000,
        side: 'ask' as const,
        source: 'insertion' as const,
        fromMs: 1_000,
        toMs: 3_000,
      },
    ];
    const out = filterIcebergLevelsOutsideInsertions(levels, insertions, { priceEps: 0.0025 });
    expect(out).toHaveLength(2);
    expect(out.every((l) => l.source === 'insertion' || Math.abs(l.price - 12.4) < 1e-9)).toBe(true);
  });
});

describe('buildClusterChartInsertionBursts', () => {
  it('суммирует buy+sell в 200мс бакете', () => {
    const t0 = Math.floor(1_700_000_200_000 / 200) * 200;
    const bursts = buildClusterChartInsertionBursts([
      { timeMs: t0 + 10, price: 12.41, qty: 5_000, quoteQty: 0, side: 'sell' },
      { timeMs: t0 + 50, price: 12.4, qty: 4_000, quoteQty: 0, side: 'buy' },
      { timeMs: t0 + 250, price: 12.39, qty: 1_000, quoteQty: 0, side: 'sell' },
    ]);
    expect(bursts.length).toBe(2);
    expect(bursts[0]?.totalQty).toBe(9_000);
    expect(bursts[0]?.sellQty).toBe(5_000);
    expect(bursts[0]?.buyQty).toBe(4_000);
  });
});

describe('buildClusterChartInsertionLegs', () => {
  it('склеивает одну сторону при маленьком gap', () => {
    const legs = buildClusterChartInsertionLegs([
      { timeMs: 1000, price: 12.41, qty: 100, quoteQty: 0, side: 'sell' },
      { timeMs: 1100, price: 12.405, qty: 200, quoteQty: 0, side: 'sell' },
      { timeMs: 2000, price: 12.41, qty: 50, quoteQty: 0, side: 'buy' },
    ]);
    expect(legs).toHaveLength(2);
    expect(legs[0]?.qty).toBe(300);
    expect(legs[0]?.minPrice).toBe(12.405);
  });
});

describe('resolveClusterChartInsertionSweepSide', () => {
  it('берёт sell, когда buy POC у низа и buy > sell', () => {
    const side = resolveClusterChartInsertionSweepSide({
      buyQty: 980,
      sellQty: 890,
      minPrice: 83196,
      maxPrice: 83237,
      buyByPrice: new Map([['83200', 977], ['83238', 3]]),
      sellByPrice: new Map([
        ['83237', 50],
        ['83220', 100],
        ['83200', 20],
        ['83196', 20],
      ]),
    });
    expect(side).toBe('sell');
  });
});

describe('SI-12.26 tape / insertion', () => {
  it('SI входит в tape-ice gate', () => {
    expect(isMoexSiFutureTapeSymbol('SI-12.26')).toBe(true);
    expect(usesMoexTapeIceDetection('SI-12.26')).toBe(true);
    expect(usesMoexTapeIceDetection('MOEX:SI-3.27')).toBe(true);
  });

  it('ловит вставку 17:34:52 в 83200', () => {
    if (!existsSync(SI_WINDOW_FIXTURE)) {
      console.warn('skip SI fixture', SI_WINDOW_FIXTURE);
      return;
    }
    const raw = JSON.parse(readFileSync(SI_WINDOW_FIXTURE, 'utf8')) as {
      events: Array<{
        t: string;
        kind: string;
        trade?: { price: number; qty: number; side: 'buy' | 'sell' };
      }>;
    };
    const trades: ClusterChartTrade[] = raw.events
      .filter((e) => e.kind === 'trade' && e.trade)
      .map((e) => ({
        timeMs: Date.parse(e.t),
        price: e.trade!.price,
        qty: e.trade!.qty,
        quoteQty: e.trade!.price * e.trade!.qty,
        side: e.trade!.side,
      }));
    const hits = collectClusterChartInsertionLevels('SI-12.26', trades);
    const near = hits.filter(
      (h) => Math.abs(h.fromMs - SI_KNOWN_MS) < 5_000 || Math.abs(h.toMs - SI_KNOWN_MS) < 5_000,
    );
    expect(near.length).toBeGreaterThanOrEqual(1);
    const hit = near.find((h) => Math.abs(h.stopPrice - 83200) < 1e-9);
    expect(hit).toBeTruthy();
    expect(hit?.kind).toBe('sell-then-buy');
    expect(hit!.responseVolume).toBeGreaterThan(hit!.sweepVolume * 0.5);
    expect(hit!.sweepVolume).toBeGreaterThan(500);
  });
});
