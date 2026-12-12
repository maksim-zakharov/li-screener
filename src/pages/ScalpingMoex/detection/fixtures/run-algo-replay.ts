// @ts-nocheck
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  aggregateMoexAlgoClips,
  detectMoexAlgoPatterns,
  type MoexAlgoPattern,
  type MoexAlgoTrade,
} from '../moex-algo-detection';

const fixturesDir = join(process.cwd(), 'src/ScalpingMoex/detection/fixtures');

interface TradeRow {
  event_ms: string | number;
  recv_ms: string | number;
  price: number;
  qty: number;
  side: string;
}

/**
 * Загружает сделки: time = event_ms (как Alor timestamp на фронте).
 */
function loadTrades(): MoexAlgoTrade[] {
  return readFileSync(join(fixturesDir, 'cnyrub_tom_trades_all.ndjson'), 'utf8')
    .trim()
    .split(/\n/)
    .map((line) => {
      const row = JSON.parse(line) as TradeRow;
      return {
        time: Number(row.event_ms),
        volume: row.qty,
        side: (row.side === 'sell' ? 'sell' : 'buy') as 'buy' | 'sell',
      };
    })
    .sort((a, b) => a.time - b.time);
}

/**
 * Проверяет, что клипы серии лежат на сетке intervalMs ± tolerance.
 */
function validatePatternGrid(
  clips: MoexAlgoTrade[],
  pattern: MoexAlgoPattern,
  toleranceMs: number,
): { ok: boolean; matched: number; expectedSlots: number; detail: string } {
  const series = clips.filter(
    (c) =>
      c.side === pattern.side &&
      c.time >= pattern.startTime &&
      c.time <= pattern.lastTime &&
      Math.abs(c.volume - pattern.volume) / Math.max(pattern.volume, 1) <= 0.02,
  );
  if (series.length < pattern.count) {
    // Допускаем допуск объёма шире при склейке — берём по времени слоты
  }

  const byTime = clips
    .filter((c) => c.side === pattern.side && c.time >= pattern.startTime && c.time <= pattern.lastTime)
    .filter((c) => Math.abs(c.volume - pattern.volume) / Math.max(pattern.volume, 1) <= 0.05);

  let matched = 0;
  const used = new Set<number>();
  for (const clip of byTime) {
    const slot = Math.round((clip.time - pattern.startTime) / pattern.intervalMs);
    if (slot < 0 || used.has(slot)) continue;
    const expected = pattern.startTime + slot * pattern.intervalMs;
    if (Math.abs(clip.time - expected) <= toleranceMs) {
      matched += 1;
      used.add(slot);
    }
  }
  const expectedSlots = Math.round((pattern.lastTime - pattern.startTime) / pattern.intervalMs) + 1;
  const ok = matched >= pattern.count && matched / expectedSlots >= 0.3;
  return {
    ok,
    matched,
    expectedSlots,
    detail: `matched=${matched}/${expectedSlots} count=${pattern.count} vol=${pattern.volume} iv=${pattern.intervalMs}`,
  };
}

function main(): void {
  if (!existsSync(join(fixturesDir, 'cnyrub_tom_trades_all.ndjson'))) {
    process.stderr.write('Нет фикстур trades\n');
    process.exit(1);
  }

  const trades = loadTrades();
  const lastTime = trades[trades.length - 1]!.time;
  const clips = aggregateMoexAlgoClips(trades, 50);

  // Скользящее окно как на фронте (буфер ~500 сделок): реплеим кусками
  const windowSize = 500;
  const found = new Map<string, MoexAlgoPattern>();
  for (let end = 20; end <= trades.length; end++) {
    const start = Math.max(0, end - windowSize);
    const slice = trades.slice(start, end);
    const nowMs = slice[slice.length - 1]!.time + 1_000;
    for (const p of detectMoexAlgoPatterns(slice, { nowMs })) {
      const key = `${p.side}:${p.volume}:${p.intervalMs}`;
      const prev = found.get(key);
      if (!prev || p.count > prev.count) found.set(key, p);
    }
  }

  // Полный день одним прогоном
  const fullPatterns = detectMoexAlgoPatterns(trades, { nowMs: lastTime + 1_000 });

  // Синтетика внутри реальной ленты
  const synthVolume = 1337;
  const synthInterval = 4_000;
  const synthStart = trades[Math.floor(trades.length * 0.3)]!.time + 50_000;
  const synthTrades: MoexAlgoTrade[] = [...trades];
  for (let i = 0; i < 6; i++) {
    synthTrades.push({
      time: synthStart + i * synthInterval,
      volume: synthVolume,
      side: 'buy',
    });
  }
  const synthPatterns = detectMoexAlgoPatterns(synthTrades, {
    nowMs: synthStart + 5 * synthInterval + 1_000,
  });
  const synthHit = synthPatterns.some(
    (p) =>
      p.side === 'buy' &&
      p.volume === synthVolume &&
      Math.abs(p.intervalMs - synthInterval) <= 50 &&
      p.count >= 4,
  );

  const validations = [...found.values()].map((p) => ({
    pattern: {
      side: p.side,
      volume: p.volume,
      intervalMs: p.intervalMs,
      count: p.count,
      active: p.active,
    },
    ...validatePatternGrid(clips, p, 150),
  }));

  const fullValidations = fullPatterns.map((p) => ({
    pattern: {
      side: p.side,
      volume: p.volume,
      intervalMs: p.intervalMs,
      count: p.count,
      active: p.active,
    },
    ...validatePatternGrid(clips, p, 150),
  }));

  const report = {
    trades: trades.length,
    clips: clips.length,
    slidingUnique: [...found.values()]
      .sort((a, b) => b.count - a.count)
      .map((p) => ({
        side: p.side,
        volume: p.volume,
        intervalMs: p.intervalMs,
        count: p.count,
        active: p.active,
      })),
    fullDay: fullPatterns,
    slidingValidated: {
      ok: validations.filter((v) => v.ok).length,
      fail: validations.filter((v) => !v.ok).length,
      items: validations,
    },
    fullValidated: {
      ok: fullValidations.filter((v) => v.ok).length,
      fail: fullValidations.filter((v) => !v.ok).length,
      items: fullValidations,
    },
    syntheticOk: synthHit,
  };

  writeFileSync(join(fixturesDir, 'algo-validation-report.json'), JSON.stringify(report, null, 2));
  process.stdout.write(
    JSON.stringify(
      {
        trades: trades.length,
        slidingHits: found.size,
        slidingOk: report.slidingValidated.ok,
        slidingFail: report.slidingValidated.fail,
        fullHits: fullPatterns.length,
        fullOk: report.fullValidated.ok,
        fullFail: report.fullValidated.fail,
        syntheticOk: synthHit,
        top: report.slidingUnique.slice(0, 10),
      },
      null,
      2,
    ) + '\n',
  );

  if (!synthHit) process.exitCode = 1;
}

main();
