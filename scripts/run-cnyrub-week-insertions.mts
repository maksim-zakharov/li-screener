import { readFileSync, writeFileSync } from 'node:fs';
import { collectClusterChartInsertionLevels } from '../src/ClusterChart/cluster-chart-insertion.ts';

const days = ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'];
const base =
  'C:/Users/Lenovo-Max89701/.cursor/projects/d-Projects-smartmoney-client/agent-tools';
/** Локальное время пользователя (UTC+5). */
const TZ = 'Asia/Yekaterinburg';

function fmtTime(ms: number): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${get('hour')}:${get('minute')}:${get('second')}.${String(ms % 1000).padStart(3, '0')}`;
}

function p4(n: number): string {
  return (Math.round(n * 10_000) / 10_000).toFixed(4);
}

const report: Array<{
  day: string;
  trades: number;
  insertions: number;
  rows: Array<Record<string, unknown>>;
}> = [];

for (const day of days) {
  const trades = JSON.parse(readFileSync(`${base}/cnyrub-tom-${day}-trades.json`, 'utf8'));
  const hits = collectClusterChartInsertionLevels('CNYRUB_TOM', trades);
  const rows = hits
    .slice()
    .sort((a, b) => a.fromMs - b.fromMs)
    .map((h, i) => ({
      n: i + 1,
      day,
      from: fmtTime(h.fromMs),
      to: fmtTime(h.toMs),
      kind: h.kind,
      iceSide: h.iceSide,
      stop: p4(h.stopPrice),
      sweep: `${p4(h.sweepMinPrice)} – ${p4(h.sweepMaxPrice)}`,
      burst: Math.round(h.burstVolume),
      sweepVol: Math.round(h.sweepVolume),
      responseVol: Math.round(h.responseVolume),
      stopVol: Math.round(h.stopVolume),
      conc: Math.round(h.concentration * 1000) / 1000,
      iceVol: Math.round(h.iceVolume),
      isRound: h.isRound,
    }));
  report.push({ day, trades: trades.length, insertions: rows.length, rows });
  console.log(`=== ${day} trades=${trades.length} insertions=${rows.length}`);
  for (const r of rows) {
    console.log(
      `  ${r.from} → ${r.to} | stop ${r.stop} | ${r.kind} ${r.iceSide} | sweep ${r.sweep} | burst ${r.burst} sweepVol ${r.sweepVol} resp ${r.responseVol} stopVol ${r.stopVol} ice ${r.iceVol}`,
    );
  }
}

writeFileSync(`${base}/cnyrub-tom-week-insertions.json`, JSON.stringify(report, null, 2), 'utf8');
console.log(`TOTAL ${report.reduce((s, d) => s + d.insertions, 0)}`);
