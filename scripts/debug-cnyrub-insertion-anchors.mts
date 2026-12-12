import { readFileSync } from 'node:fs';
import { collectClusterChartInsertionLevels } from '../src/ClusterChart/cluster-chart-insertion.ts';

const trades = JSON.parse(
  readFileSync(
    'C:/Users/Lenovo-Max89701/.cursor/projects/d-Projects-smartmoney-client/agent-tools/cnyrub-tom-2026-12-11-trades.json',
    'utf8',
  ),
);

const anchors: Array<[string, number, number[]]> = [
  ['A 19:45:51', Date.parse('2026-12-11T14:45:51.000Z'), [12.41, 12.41]],
  ['B 19:46:25', Date.parse('2026-12-11T14:46:25.000Z'), [12.3975, 12.4]],
  ['C 19:50:38', Date.parse('2026-12-11T14:50:38.000Z'), [12.3925, 12.395]],
  ['D 19:54:03', Date.parse('2026-12-11T14:54:03.000Z'), [12.4, 12.375, 12.38]],
];

const hits = collectClusterChartInsertionLevels('CNYRUB_TOM', trades);

function top(m: Map<number, number>, n = 10) {
  return [...m.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([p, q]) => ({ p: p.toFixed(4), q }));
}

for (const [name, ms, watch] of anchors) {
  const near = hits.filter((h) => Math.abs(h.fromMs - ms) < 2500);
  console.log(`\n==== ${name} hits=${near.length}`);
  for (const h of near) {
    console.log(
      JSON.stringify({
        stop: h.stopPrice,
        isRound: h.isRound,
        sweep: [h.sweepMinPrice, h.sweepMaxPrice],
        sweepVol: h.sweepVolume,
        resp: h.responseVolume,
        stopVol: h.stopVolume,
        ice: h.iceVolume,
        from: new Date(h.fromMs).toISOString(),
        to: new Date(h.toMs).toISOString(),
      }),
    );
  }
  const window = trades.filter((t: { timeMs: number }) => t.timeMs >= ms - 800 && t.timeMs <= ms + 2500);
  const buyBy = new Map<number, number>();
  const sellBy = new Map<number, number>();
  for (const t of window as Array<{ side: string; price: number; qty: number }>) {
    const m = t.side === 'buy' ? buyBy : sellBy;
    m.set(t.price, (m.get(t.price) || 0) + t.qty);
  }
  console.log('buy top', top(buyBy));
  console.log('sell top', top(sellBy));
  for (const p of watch) {
    let b = 0;
    let s = 0;
    for (const [price, q] of buyBy) if (Math.abs(price - p) < 1e-9) b += q;
    for (const [price, q] of sellBy) if (Math.abs(price - p) < 1e-9) s += q;
    // also soft near
    let bNear = 0;
    let sNear = 0;
    for (const [price, q] of buyBy) if (Math.abs(price - p) <= 0.0025) bNear += q;
    for (const [price, q] of sellBy) if (Math.abs(price - p) <= 0.0025) sNear += q;
    console.log(`watch ${p.toFixed(4)} exact buy=${b} sell=${s} | ±0.0025 buy=${bNear} sell=${sNear}`);
  }
}
