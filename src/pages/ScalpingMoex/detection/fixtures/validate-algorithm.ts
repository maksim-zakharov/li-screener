// @ts-nocheck
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MoexIcebergDetector } from '../moex-iceberg-detection';

const fixturesDir = join(process.cwd(), 'src/ScalpingMoex/detection/fixtures');

interface TradeRow {
  recv_ms: string | number;
  price: number;
  qty: number;
  side: string;
}

interface BookRow {
  time_ms: string | number;
  bids_json: string;
  asks_json: string;
}

interface Level {
  price: number;
  volume: number;
}

interface TimelinePoint {
  /** Время события, ms */
  t: number;
  /** Видимый объём на цене (null = уровня нет) */
  vol: number | null;
  /** Суммарный qty сделок resting с прошлого снимка */
  traded: number;
  /** Засчитан ли refill детектором в этот момент */
  refill?: boolean;
}

/**
 * Загружает и сортирует поток CH по received_at.
 */
function loadEvents(): Array<
  | { kind: 't'; t: number; price: number; qty: number; side: 'buy' | 'sell' }
  | { kind: 'b'; t: number; bids: Level[]; asks: Level[] }
> {
  const trades = readFileSync(join(fixturesDir, 'cnyrub_tom_trades_all.ndjson'), 'utf8')
    .trim()
    .split(/\n/)
    .map((line) => JSON.parse(line) as TradeRow);
  const books = readFileSync(join(fixturesDir, 'cnyrub_tom_ob_all.ndjson'), 'utf8')
    .trim()
    .split(/\n/)
    .map((line) => JSON.parse(line) as BookRow);

  const events: Array<
    | { kind: 't'; t: number; price: number; qty: number; side: 'buy' | 'sell' }
    | { kind: 'b'; t: number; bids: Level[]; asks: Level[] }
  > = [];

  for (const row of trades) {
    events.push({
      kind: 't',
      t: Number(row.recv_ms),
      price: row.price,
      qty: row.qty,
      side: row.side === 'sell' ? 'sell' : 'buy',
    });
  }
  for (const row of books) {
    events.push({
      kind: 'b',
      t: Number(row.time_ms),
      bids: JSON.parse(row.bids_json) as Level[],
      asks: JSON.parse(row.asks_json) as Level[],
    });
  }
  events.sort((a, b) => a.t - b.t || (a.kind === 'b' ? -1 : 1));
  return events;
}

function volAt(levels: Level[], price: number): number | null {
  const row = levels.find((l) => Math.abs(l.price - price) < 1e-9);
  return row ? row.volume : null;
}

/**
 * Строит таймлайн объёма на цене/стороне и отмечает моменты refill.
 */
function buildTimeline(
  events: ReturnType<typeof loadEvents>,
  price: number,
  side: 'bid' | 'ask',
  refillTimes: number[],
): TimelinePoint[] {
  const aggressor: 'buy' | 'sell' = side === 'ask' ? 'buy' : 'sell';
  const points: TimelinePoint[] = [];
  let pendingTradeQty = 0;
  let lastVol: number | null = null;

  for (const event of events) {
    if (event.kind === 't') {
      if (event.side === aggressor && Math.abs(event.price - price) < 1e-9) {
        pendingTradeQty += event.qty;
      }
      continue;
    }
    const book = side === 'bid' ? event.bids : event.asks;
    const vol = volAt(book, price);
    const isRefill = refillTimes.some((rt) => Math.abs(rt - event.t) < 1);
    if (vol !== lastVol || pendingTradeQty > 0 || isRefill) {
      points.push({
        t: event.t,
        vol,
        traded: pendingTradeQty,
        refill: isRefill || undefined,
      });
      lastVol = vol;
      pendingTradeQty = 0;
    }
  }
  return points;
}

/**
 * Проверяет, что около момента refill есть сделка и восстановление объёма.
 */
function validateRefill(
  timeline: TimelinePoint[],
  refillAt: number,
  windowMs = 5_000,
): { ok: boolean; reason: string } {
  const idx = timeline.findIndex((p) => Math.abs(p.t - refillAt) < 1);
  if (idx < 0) {
    return { ok: false, reason: 'нет снимка в момент refill' };
  }
  const window = timeline.filter((p) => p.t >= refillAt - windowMs && p.t <= refillAt);
  const tradedBefore = window.reduce((s, p) => s + p.traded, 0);
  const vols = window.map((p) => p.vol).filter((v): v is number => v != null && v > 0);
  const hadDrop =
    window.some((p, i) => {
      if (i === 0 || p.vol == null) return false;
      const prev = window[i - 1]?.vol;
      return prev != null && p.vol < prev;
    }) || window.some((p) => p.vol === null);

  const atRefill = timeline[idx]!;
  const tipRestored = atRefill.vol != null && atRefill.vol > 0;

  // Неявный refill: сделки съели tip, объём на снимке снова «полный»
  const implicitOk = tradedBefore > 0 && tipRestored;
  // Явный: была просадка/уход и затем восстановление
  const explicitOk = tradedBefore > 0 && hadDrop && tipRestored;

  if (explicitOk || implicitOk) {
    return {
      ok: true,
      reason: explicitOk
        ? `явный: traded=${tradedBefore}, drop→restore vol=${atRefill.vol}`
        : `неявный: traded=${tradedBefore}, vol=${atRefill.vol}`,
    };
  }
  return {
    ok: false,
    reason: `нет паттерна: traded=${tradedBefore}, hadDrop=${hadDrop}, vol=${atRefill.vol}`,
  };
}

function main(): void {
  if (
    !existsSync(join(fixturesDir, 'cnyrub_tom_trades_all.ndjson')) ||
    !existsSync(join(fixturesDir, 'cnyrub_tom_ob_all.ndjson'))
  ) {
    process.stderr.write('Нет фикстур CH\n');
    process.exit(1);
  }

  const events = loadEvents();

  // --- 1) Синтетический айсберг внутри реального потока ---
  const baseT = events[Math.floor(events.length * 0.4)]!.t;
  const synthPrice = 12.7777;
  const synthEvents = [...events];
  // вставляем классический refill×3
  let insertT = baseT + 1;
  const synthBook = (vol: number): (typeof events)[number] => ({
    kind: 'b',
    t: insertT,
    bids: [{ price: synthPrice, volume: vol }],
    asks: [{ price: synthPrice + 0.01, volume: 100 }],
  });
  for (let i = 0; i < 3; i++) {
    insertT += 200;
    synthEvents.push(synthBook(1000));
    insertT += 50;
    synthEvents.push({
      kind: 't',
      t: insertT,
      price: synthPrice,
      qty: 1000,
      side: 'sell',
    });
    insertT += 50;
    synthEvents.push(synthBook(200));
    insertT += 100;
    synthEvents.push(synthBook(1000));
  }
  synthEvents.sort((a, b) => a.t - b.t || (a.kind === 'b' ? -1 : 1));

  const synthDetector = new MoexIcebergDetector({
    minRefills: 3,
    hiddenRatio: 2,
    minVisibleVolume: 0,
    refillWindowMs: 10_000,
    refillMaxDelayMs: 2_000,
    decayMs: 60_000,
  });
  let synthFound = false;
  for (const event of synthEvents) {
    if (event.kind === 't') {
      synthDetector.onTrades(
        [{ time: event.t, price: event.price, volume: event.qty, side: event.side }],
        event.t,
      );
    } else {
      const levels = [
        ...event.bids.map((l) => ({ ...l, side: 'bid' as const })),
        ...event.asks.map((l) => ({ ...l, side: 'ask' as const })),
      ];
      synthDetector.onOrderbook(levels, event.t);
    }
    const hit = synthDetector
      .getCandidates(event.t)
      .some((c) => Math.abs(c.price - synthPrice) < 1e-9 && c.side === 'bid');
    if (hit) synthFound = true;
  }

  // --- 2) Реальные детекции + валидация refill по таймлайну ---
  const detector = new MoexIcebergDetector({
    minRefills: 2,
    hiddenRatio: 1.5,
    refillMaxDelayMs: 5_000,
    refillWindowMs: 30_000,
    decayMs: 300_000,
    minVisibleVolume: 0,
  });

  type Hit = {
    side: 'bid' | 'ask';
    price: number;
    cluster: number;
    tip: number;
    refills: number;
    refillTimes: number[];
    at: number;
  };
  const hits: Hit[] = [];
  const refillLog = new Map<string, number[]>();

  // Патчим через наблюдение: сравниваем refillCount между тиками нельзя — храним через дубль.
  // Вместо этого после детекции восстановим refillTimes из повторного прогона с хуком.
  // Проще: второй прогон с обёрткой состояния не нужен — валидируем по эвристике drop/restore
  // вокруг моментов, когда кандидат впервые стал active.

  let lastMs = 0;
  const firstSeen = new Map<string, Hit>();
  for (const event of events) {
    lastMs = event.t;
    if (event.kind === 't') {
      detector.onTrades(
        [{ time: event.t, price: event.price, volume: event.qty, side: event.side }],
        event.t,
      );
    } else {
      const levels = [
        ...event.bids.map((l) => ({ ...l, side: 'bid' as const })),
        ...event.asks.map((l) => ({ ...l, side: 'ask' as const })),
      ];
      detector.onOrderbook(levels, event.t);
    }
    for (const c of detector.getCandidates(event.t)) {
      const key = `${c.side}:${c.price}`;
      if (!firstSeen.has(key)) {
        firstSeen.set(key, {
          side: c.side,
          price: c.price,
          cluster: c.clusterVolume,
          tip: c.peakVisibleVolume,
          refills: c.refillCount,
          refillTimes: [],
          at: event.t,
        });
      }
    }
  }

  // Третий прогон: собираем refillTimes, подглядывая через tipSize-скачки нельзя.
  // Инструментируем копией логики: считаем явные refill-эвристики на тех же ценах.
  // Для валидации: вокруг firstSeen.at ищем 2+ паттерна trade→drop→restore за 30с до детекции.
  const validations: Array<{
    key: string;
    ok: boolean;
    patternCount: number;
    detail: string;
  }> = [];

  for (const [key, hit] of firstSeen) {
    const timeline = buildTimeline(events, hit.price, hit.side, []);
    const before = timeline.filter((p) => p.t <= hit.at && p.t >= hit.at - 30_000);
    let patterns = 0;
    for (let i = 1; i < before.length; i++) {
      const prev = before[i - 1]!;
      const cur = before[i]!;
      const traded = before
        .slice(Math.max(0, i - 5), i + 1)
        .reduce((s, p) => s + p.traded, 0);
      const dropped =
        (prev.vol != null && cur.vol != null && cur.vol < prev.vol) ||
        (prev.vol != null && cur.vol == null);
      const restored =
        cur.vol != null &&
        cur.vol > 0 &&
        ((prev.vol != null && cur.vol > prev.vol) || prev.vol == null);
      const implicit =
        traded > 0 &&
        prev.vol != null &&
        cur.vol != null &&
        traded >= prev.vol * 0.5 &&
        cur.vol >= prev.vol * 0.5;
      if (traded > 0 && ((dropped && restored) || implicit)) {
        patterns += 1;
      }
    }
    const ok = patterns >= 2 || (hit.refills >= 2 && patterns >= 1);
    validations.push({
      key,
      ok,
      patternCount: patterns,
      detail: `refills=${hit.refills} cluster=${hit.cluster} tip=${hit.tip} patterns≈${patterns}`,
    });
  }

  // Более точная валидация: повторный прогон с перехватом refillTimes
  const instrumented = new MoexIcebergDetector({
    minRefills: 2,
    hiddenRatio: 1.5,
    refillMaxDelayMs: 5_000,
    refillWindowMs: 30_000,
    decayMs: 300_000,
    minVisibleVolume: 0,
  });
  const origOnBook = instrumented.onOrderbook.bind(instrumented);
  // Доступ к private через any для сбора refillTimes
  const levelsMap = (instrumented as unknown as { _levels: Map<string, { refillTimes: number[]; price: number; side: 'bid' | 'ask' }> })._levels;

  for (const event of events) {
    if (event.kind === 't') {
      instrumented.onTrades(
        [{ time: event.t, price: event.price, volume: event.qty, side: event.side }],
        event.t,
      );
    } else {
      const levels = [
        ...event.bids.map((l) => ({ ...l, side: 'bid' as const })),
        ...event.asks.map((l) => ({ ...l, side: 'ask' as const })),
      ];
      const before = new Map<string, number>();
      for (const [k, st] of levelsMap) {
        before.set(k, st.refillTimes.length);
      }
      origOnBook(levels, event.t);
      for (const [k, st] of levelsMap) {
        const prev = before.get(k) ?? 0;
        if (st.refillTimes.length > prev) {
          const list = refillLog.get(k) ?? [];
          list.push(...st.refillTimes.slice(prev));
          refillLog.set(k, list);
        }
      }
    }
  }

  const refillValidations: Array<{
    key: string;
    refillAt: number;
    ok: boolean;
    reason: string;
  }> = [];
  let refillOk = 0;
  let refillFail = 0;
  for (const [key, times] of refillLog) {
    const [sideStr, priceStr] = key.split('_');
    // key format from moexIcebergLevelStateKey: `${price}_${side}`
    const parts = key.split('_');
    const side = parts[parts.length - 1] as 'bid' | 'ask';
    const price = Number(parts.slice(0, -1).join('_'));
    const timeline = buildTimeline(events, price, side, times);
    for (const rt of times) {
      const v = validateRefill(timeline, rt);
      refillValidations.push({ key: `${side}:${price}`, refillAt: rt, ...v });
      if (v.ok) refillOk += 1;
      else refillFail += 1;
    }
  }

  const report = {
    events: events.length,
    syntheticIcebergDetected: synthFound,
    softDetections: [...firstSeen.values()].map((h) => ({
      side: h.side,
      price: h.price,
      cluster: h.cluster,
      tip: h.tip,
      refills: h.refills,
    })),
    heuristicAroundDetection: validations,
    refillEvents: {
      total: refillOk + refillFail,
      ok: refillOk,
      fail: refillFail,
      failSamples: refillValidations.filter((v) => !v.ok).slice(0, 10),
      okSamples: refillValidations.filter((v) => v.ok).slice(0, 5),
    },
  };

  writeFileSync(join(fixturesDir, 'validation-report.json'), JSON.stringify(report, null, 2));
  process.stdout.write(
    JSON.stringify(
      {
        syntheticOk: synthFound,
        softHits: firstSeen.size,
        refillOk,
        refillFail,
        heuristicOk: validations.filter((v) => v.ok).length,
        heuristicFail: validations.filter((v) => !v.ok).length,
      },
      null,
      2,
    ) + '\n',
  );

  if (!synthFound || refillFail > refillOk) {
    process.exitCode = 1;
  }
}

main();
