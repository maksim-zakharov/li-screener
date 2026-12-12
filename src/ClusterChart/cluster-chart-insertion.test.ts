import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildClusterChartInsertionLegs,
  collectClusterChartInsertionLevels,
  isClusterChartCnyRoundPrice,
  pickClusterChartInsertionStopPrice,
  type ClusterChartInsertionLeg,
} from './cluster-chart-insertion';
import { collectClusterChartMarketIceLevels } from './cluster-chart-market-ice';
import type { ClusterChartTrade } from './cluster-chart-types';

const DAY_FIXTURE =
  'C:/Users/Lenovo-Max89701/.cursor/projects/d-Projects-smartmoney-client/agent-tools/cnyrub-tom-2026-12-11-trades.json';

/** Локальный якорь известного кейса: 19:45:51 UTC+5 = 14:45:51 UTC. */
const KNOWN_LOCAL_MS = Date.parse('2026-12-11T14:45:51.000Z');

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
    expect(hit!.sweepVolume).toBeGreaterThanOrEqual(10_000);
    expect(hit!.responseVolume).toBeGreaterThanOrEqual(5_000);
    expect(hit!.concentration).toBeGreaterThanOrEqual(0.4);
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

    const nearKnown = insertions.filter(
      (h) => Math.abs(h.fromMs - KNOWN_LOCAL_MS) < 2_000 || Math.abs(h.toMs - KNOWN_LOCAL_MS) < 2_000,
    );

    // Лог для чата / CI
    // eslint-disable-next-line no-console
    console.log(
      JSON.stringify(
        {
          trades: trades.length,
          insertions: insertions.length,
          marketIce: marketIce.length,
          knownNear: nearKnown.map((h) => ({
            kind: h.kind,
            stop: h.stopPrice,
            sweep: Math.round(h.sweepVolume),
            response: Math.round(h.responseVolume),
            stopVol: Math.round(h.stopVolume),
            conc: Number(h.concentration.toFixed(2)),
            ice: Math.round(h.iceVolume),
            fromMs: h.fromMs,
            range: `${h.sweepMinPrice}–${h.sweepMaxPrice}`,
          })),
          topInsertions: insertions
            .slice()
            .sort((a, b) => b.sweepVolume - a.sweepVolume)
            .slice(0, 12)
            .map((h) => ({
              kind: h.kind,
              stop: h.stopPrice,
              sweep: Math.round(h.sweepVolume),
              response: Math.round(h.responseVolume),
              stopVol: Math.round(h.stopVolume),
              conc: Number(h.concentration.toFixed(2)),
              ice: Math.round(h.iceVolume),
              t: new Date(h.fromMs).toISOString(),
            })),
          marketIceNearKnown: marketIce
            .filter((m) => Math.abs(m.fromMs - KNOWN_LOCAL_MS) < 3_000)
            .map((m) => ({
              side: m.side,
              price: m.price,
              ice: Math.round(m.iceVolume),
              sweep: Math.round(m.sweepVolume),
              range: `${m.sweepMinPrice}–${m.sweepMaxPrice}`,
              t: new Date(m.fromMs).toISOString(),
            })),
        },
        null,
        2,
      ),
    );

    expect(nearKnown.length).toBeGreaterThanOrEqual(1);
    const hit = nearKnown.find((h) => Math.abs(h.stopPrice - 12.41) < 1e-9);
    expect(hit).toBeTruthy();
    expect(hit?.kind).toBe('sell-then-buy');
    expect(hit!.sweepVolume).toBeGreaterThan(20_000);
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
