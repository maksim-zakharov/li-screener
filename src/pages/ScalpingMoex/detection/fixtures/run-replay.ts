// @ts-nocheck
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MoexIcebergDetector } from '../moex-iceberg-detection';

const fixturesDir = join(process.cwd(), 'src/ScalpingMoex/detection/fixtures');

const trades = readFileSync(join(fixturesDir, 'cnyrub_tom_trades_all.ndjson'), 'utf8')
  .trim()
  .split(/\n/)
  .map((line) => JSON.parse(line) as {
    recv_ms: string;
    event_ms: string;
    price: number;
    qty: number;
    side: string;
  });

const books = readFileSync(join(fixturesDir, 'cnyrub_tom_ob_all.ndjson'), 'utf8')
  .trim()
  .split(/\n/)
  .map((line) => JSON.parse(line) as {
    time_ms: string;
    bids_json: string;
    asks_json: string;
  });

interface Ev {
  kind: 't' | 'b';
  time: number;
  trade?: { time: number; price: number; volume: number; side: 'buy' | 'sell' };
  levels?: Array<{ price: number; volume: number; side: 'bid' | 'ask' }>;
}

const events: Ev[] = [];
for (const row of trades) {
  const time = Number(row.recv_ms);
  events.push({
    kind: 't',
    time,
    trade: {
      time,
      price: row.price,
      volume: row.qty,
      side: row.side === 'sell' ? 'sell' : 'buy',
    },
  });
}
for (const row of books) {
  const time = Number(row.time_ms);
  const levels: NonNullable<Ev['levels']> = [];
  for (const lvl of JSON.parse(row.bids_json) as Array<{ price: number; volume: number }>) {
    levels.push({ price: lvl.price, volume: lvl.volume, side: 'bid' });
  }
  for (const lvl of JSON.parse(row.asks_json) as Array<{ price: number; volume: number }>) {
    levels.push({ price: lvl.price, volume: lvl.volume, side: 'ask' });
  }
  events.push({ kind: 'b', time, levels });
}
events.sort((a, b) => a.time - b.time || (a.kind === 'b' ? -1 : 1));

const detector = new MoexIcebergDetector({
  minRefills: 1,
  hiddenRatio: 0.1,
  refillMaxDelayMs: 30_000,
  refillWindowMs: 120_000,
  decayMs: 3_600_000,
  minVisibleVolume: 0,
});

let peak = 0;
let peakList: unknown[] = [];
let last = 0;
for (const event of events) {
  last = event.time;
  if (event.kind === 't' && event.trade) {
    detector.onTrades([event.trade], event.time);
  } else if (event.levels) {
    detector.onOrderbook(event.levels, event.time);
  }
  const candidates = detector.getCandidates(event.time);
  if (candidates.length > peak) {
    peak = candidates.length;
    peakList = candidates;
  }
}

const report = {
  trades: trades.length,
  books: books.length,
  events: events.length,
  peak,
  final: detector.getCandidates(last),
  peakTop: peakList.slice(0, 15),
};

writeFileSync(join(fixturesDir, 'replay-report.json'), JSON.stringify(report, null, 2));
process.stdout.write(`peak=${peak} final=${report.final.length}\n`);
