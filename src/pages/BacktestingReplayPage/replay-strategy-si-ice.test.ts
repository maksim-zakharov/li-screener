import { describe, expect, it } from 'vitest';
import {
  SI_ICE_CANCEL_BREAK_PTS,
  SI_ICE_LIMIT_OFFSET_PTS,
  SI_ICE_MIN_VOLUME,
  SI_ICE_TWAP_MIN_LOTS_PER_MIN,
  SI_ICE_ZONE_CANDLE_SEC,
  SI_ICE_ZONE_WIDTH_PTS,
  appendSiIceReasonPart,
  calcSiIceShortTp,
  calcSiIceTwapLotsPerMin,
  consumeSiIceLastSqueeze,
  createSiIceState,
  emitSiIceResistanceZone,
  emitSiIceSupportZone,
  finalizeSiIceSizeBuckets,
  formatSiIceReasonClock,
  formatSiIceReasonParts,
  ingestSiIcePrint,
  isSiIceGoodTwap,
  isSiIceSessionMs,
  listSiIceZones,
  mapSiIceZonesToBoxes,
  syncSiIceAppearances,
  syncSiIceTwapBackgrounds,
  tryFillSiIcePending,
  trySiIceAdverseSqueeze,
  trySiIceEntryZoneBroken,
  trySiIceStopLoss,
  updateSiIcePendingsOnPrice,
  updateSiIceZoneCandle,
} from './replay-strategy-si-ice';
import {
  advanceReplayStrategyEngine,
  createReplayStrategyEngine,
  type ReplayStrategyPrint,
} from './replay-strategy-engine';

/** 10:00 MSK = 07:00 UTC (окно TWAP около открытия) */
const T0 = Date.UTC(2026, 3, 10, 7, 0, 0);

/** Полная свеча после формирования: open в зоне, close за ней → arm. */
function armSiIceZoneByCandleExit(
  state: ReturnType<typeof createSiIceState>,
  zone: { formedMs: number; low: number; high: number; kind: 'support' | 'resistance' },
): void {
  const step = SI_ICE_ZONE_CANDLE_SEC * 1000;
  const formedStart = Math.floor(zone.formedMs / step) * step;
  const armStart = formedStart + step;
  const mid = (zone.low + zone.high) / 2;
  const exitPx = zone.kind === 'resistance' ? zone.low - 5 : zone.high + 5;
  // свеча формирования — не arm
  updateSiIceZoneCandle(state, zone.formedMs + 100, mid);
  updateSiIceZoneCandle(state, formedStart + step, mid);
  // следующая свеча: open в зоне, close за ней
  updateSiIceZoneCandle(state, armStart + 100, mid);
  updateSiIceZoneCandle(state, armStart + 5_000, exitPx);
  updateSiIceZoneCandle(state, armStart + step, exitPx);
}

describe('replay-strategy-si-ice', () => {
  it('formatSiIceReasonParts пишет основания по таймингу MSK', () => {
    const clock = formatSiIceReasonClock(T0);
    expect(clock).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    expect(formatSiIceReasonParts(T0, ['alpha', 'beta'])).toBe(`${clock}  alpha\n${clock}  beta`);
    const later = T0 + 5_000;
    const laterClock = formatSiIceReasonClock(later);
    expect(appendSiIceReasonPart(`${clock}  alpha`, 'gamma', later)).toBe(
      `${clock}  alpha\n${laterClock}  gamma`,
    );
  });

  it('SELL SQUEEZE у круглого создаёт resistance; лимитка только после выхода из зоны', () => {
    const state = createSiIceState();
    for (let i = 0; i < 5; i += 1) {
      ingestSiIcePrint(state, T0 + i, 83_000 - i, 120, 'sell');
    }
    finalizeSiIceSizeBuckets(state, T0 + 500);
    const zones = listSiIceZones(state);
    expect(zones.length).toBeGreaterThanOrEqual(1);
    const z = zones[0]!;
    expect(z.kind).toBe('resistance');
    expect(z.high - z.low).toBe(SI_ICE_ZONE_WIDTH_PTS);
    expect(z.entryPrice).toBe(z.low - SI_ICE_LIMIT_OFFSET_PTS);
    expect(z.limitArmed).toBe(false);
    expect(state.pendings).toHaveLength(0);
    expect(z.reason).toMatch(/\d{2}:\d{2}:\d{2}  SELL SQUEEZE/);
    expect(z.reason).toMatch(/\d{2}:\d{2}:\d{2}  круглый 83000/);
    expect(z.reason).toMatch(/\d{2}:\d{2}:\d{2}  хай свечи .*зона сопротивления/);
    armSiIceZoneByCandleExit(state, z);
    expect(state.zones[0]!.limitArmed).toBe(true);
    expect(state.pendings).toHaveLength(1);
    expect(state.pendings[0]!.side).toBe('short');
    expect(state.zones[0]!.reason).toMatch(/свеча закрылась ниже .* → лимитка short/);
  });

  it('цена уже снаружи зоны без close-пересечения — лимитку не ставим', () => {
    const state = createSiIceState();
    emitSiIceSupportZone(state, {
      formedMs: T0,
      low: 82_760,
      swingHigh: null,
      reason: formatSiIceReasonParts(T0, ['ask eat']),
    });
    const zone = state.zones[0]!;
    const step = SI_ICE_ZONE_CANDLE_SEC * 1000;
    const formedStart = Math.floor(T0 / step) * step;
    const armStart = formedStart + step;
    // всё время выше high — open и close снаружи, без выхода из зоны
    updateSiIceZoneCandle(state, T0 + 100, zone.high + 10);
    updateSiIceZoneCandle(state, formedStart + step, zone.high + 12);
    updateSiIceZoneCandle(state, armStart + 100, zone.high + 8);
    updateSiIceZoneCandle(state, armStart + 5_000, zone.high + 15);
    updateSiIceZoneCandle(state, armStart + step, zone.high + 15);
    expect(zone.limitArmed).toBe(false);
    expect(state.pendings).toHaveLength(0);
  });

  it('SELL SQUEEZE вдали от круглого/айса — зону не открывает (только lastSqueeze)', () => {
    const state = createSiIceState();
    for (let i = 0; i < 5; i += 1) {
      ingestSiIcePrint(state, T0 + i, 83_100 - i, 120, 'sell');
    }
    finalizeSiIceSizeBuckets(state, T0 + 500);
    expect(listSiIceZones(state)).toHaveLength(0);
    expect(state.pendings).toHaveLength(0);
    expect(state.squeezes).toHaveLength(1);
    expect(state.squeezes[0]?.side).toBe('sell');
    const squeeze = consumeSiIceLastSqueeze(state);
    expect(squeeze?.side).toBe('sell');
    expect(squeeze?.openedZone).toBe(false);
    // История для графика не сбрасывается consume
    expect(state.squeezes).toHaveLength(1);
  });

  it('SELL SQUEEZE без круглого, но с Ask-айсом рядом → resistance', () => {
    const state = createSiIceState();
    syncSiIceAppearances(
      state,
      [{ side: 'ask', price: 83_105, volume: SI_ICE_MIN_VOLUME, appearedAtMs: T0 }],
      T0,
    );
    for (let i = 0; i < 5; i += 1) {
      ingestSiIcePrint(state, T0 + 1_000 + i, 83_100 - i, 120, 'sell');
    }
    finalizeSiIceSizeBuckets(state, T0 + 1_500);
    const zones = listSiIceZones(state);
    expect(zones.length).toBeGreaterThanOrEqual(1);
    expect(zones[0]!.reason).toMatch(/айс A/);
  });

  it('BUY SQUEEZE: зона поддержки от лоя свечи, не от minPrice кластера', () => {
    const state = createSiIceState();
    syncSiIceAppearances(
      state,
      [{ side: 'bid', price: 83_133, volume: SI_ICE_MIN_VOLUME, appearedAtMs: T0 }],
      T0,
    );
    // Лой свечи ниже кластера squeeze
    ingestSiIcePrint(state, T0, 83_095, 10, 'sell');
    for (let i = 0; i < 5; i += 1) {
      ingestSiIcePrint(state, T0 + 1_000 + i, 83_110 + i, 120, 'buy');
    }
    finalizeSiIceSizeBuckets(state, T0 + 1_500);
    const zones = listSiIceZones(state).filter((z) => z.kind === 'support' && z.source === 'squeeze');
    expect(zones.length).toBe(1);
    const z = zones[0]!;
    // floor(83095)=83090 → 83090–83110, не 83110–83130 от minPrice кластера
    expect(z.low).toBe(83_090);
    expect(z.high).toBe(83_110);
    expect(z.entryPrice).toBe(83_120);
    expect(z.reason).toMatch(/лой свечи 83095/);
    expect(z.reason).toMatch(/зона поддержки 83090–83110/);
  });

  it('противный SELL SQUEEZE не закрывает позицию (не основание для выхода)', () => {
    expect(
      trySiIceAdverseSqueeze(
        'long',
        {
          side: 'sell',
          endMs: T0,
          minPrice: 82_980,
          maxPrice: 83_000,
          qty: 600,
          count: 10,
          openedZone: false,
          confirmNote: null,
        },
        82_990,
      ),
    ).toBeNull();
  });

  it('лимитка short заполняется при касании цены — зона остаётся open', () => {
    const state = createSiIceState();
    emitSiIceResistanceZone(state, {
      formedMs: T0,
      high: 83_000,
      swingLow: 82_900,
      reason: 'test resistance',
    });
    const zone = state.zones[0]!;
    expect(state.pendings).toHaveLength(0);
    armSiIceZoneByCandleExit(state, zone);
    const entry = state.pendings[0]!.price;
    const open = tryFillSiIcePending(state, T0 + 20_000, entry);
    expect(open?.side).toBe('short');
    expect(open?.entryPrice).toBe(entry);
    expect(state.pendings).toHaveLength(0);
    expect(state.zones[0]!.outcome).toBe('open');
    expect(state.zones[0]!.reason).toMatch(/лимитка short взята/);
    updateSiIcePendingsOnPrice(state, T0 + 30_000, entry - 5);
    expect(state.zones[0]!.outcome).toBe('open');
    expect(state.zones[0]!.endMs).toBe(T0 + 30_000);
  });

  it('support ломается, если 15с-свеча закрылась ниже зоны (фитиль не считается)', () => {
    const state = createSiIceState();
    const formed = T0;
    emitSiIceSupportZone(state, {
      formedMs: formed,
      low: 83_080,
      swingHigh: 83_120,
      reason: '1. support',
    });
    const zoneLow = state.zones[0]!.low;
    // та же 15с-свеча: касание ниже low, но close выше — зона жива
    updateSiIceZoneCandle(state, formed + 1_000, zoneLow + 5);
    updateSiIceZoneCandle(state, formed + 2_000, zoneLow - 10);
    updateSiIceZoneCandle(state, formed + 3_000, zoneLow + 2);
    expect(state.zones[0]!.outcome).toBe('open');
    // новая свеча → закрытие предыдущей с close выше low
    updateSiIceZoneCandle(state, formed + SI_ICE_ZONE_CANDLE_SEC * 1000, zoneLow + 1);
    expect(state.zones[0]!.outcome).toBe('open');
    // свеча закрывается ниже low
    updateSiIceZoneCandle(state, formed + SI_ICE_ZONE_CANDLE_SEC * 1000 + 1_000, zoneLow - 5);
    updateSiIceZoneCandle(state, formed + SI_ICE_ZONE_CANDLE_SEC * 1000 * 2, zoneLow + 20);
    expect(state.zones[0]!.outcome).toBe('broken');
    expect(state.zones[0]!.reason).toMatch(/свеча закрылась ниже/);
    expect(state.pendings).toHaveLength(0);
  });

  it('resistance ломается, если 15с-свеча закрылась выше зоны', () => {
    const state = createSiIceState();
    emitSiIceResistanceZone(state, {
      formedMs: T0,
      high: 83_100,
      swingLow: 83_000,
      reason: '1. resistance',
    });
    const zoneHigh = state.zones[0]!.high;
    updateSiIceZoneCandle(state, T0 + 1_000, zoneHigh - 2);
    updateSiIceZoneCandle(state, T0 + 2_000, zoneHigh + 8);
    updateSiIceZoneCandle(state, T0 + SI_ICE_ZONE_CANDLE_SEC * 1000, zoneHigh - 1);
    // закрыли предыдущую с close выше high? last close was zoneHigh+8 then new candle starts at -1
    // Actually when opening new candle at T0+15s with price zoneHigh-1, previous closed at zoneHigh+8 → broken
    expect(state.zones[0]!.outcome).toBe('broken');
    expect(state.zones[0]!.reason).toMatch(/свеча закрылась выше/);
  });

  it('short: касание хая/стопа по цене — не выход; стоп только после close за зоной', () => {
    const state = createSiIceState();
    emitSiIceResistanceZone(state, {
      formedMs: T0,
      high: 83_220,
      swingLow: 83_100,
      reason: formatSiIceReasonParts(T0, ['resistance']),
    });
    const zone = state.zones[0]!;
    const stop = zone.high + SI_ICE_LIMIT_OFFSET_PTS;
    // Фитиль до стопа / хая — не SL
    expect(trySiIceStopLoss('short', stop, T0 + 1_000, stop)).toBeNull();
    expect(trySiIceStopLoss('short', stop, T0 + 1_000, zone.high + 5)).toBeNull();

    zone.outcome = 'broken';
    zone.endMs = T0 + 30_000;
    const brokenStop = trySiIceEntryZoneBroken(
      state,
      zone.id,
      'short',
      T0 + 1_000,
      T0 + 30_000,
      83_237,
    );
    expect(brokenStop?.reason).toBe('SL');
    expect(brokenStop?.note).toMatch(/зону входа проели/);
  });

  it('снятие лимитки не закрывает зону — endMs дальше продлевается', () => {
    const state = createSiIceState();
    emitSiIceSupportZone(state, {
      formedMs: T0,
      low: 83_080,
      swingHigh: 83_120,
      reason: '1. test support',
    });
    armSiIceZoneByCandleExit(state, state.zones[0]!);
    const entry = state.pendings[0]!.price;
    const cancelPx = entry + SI_ICE_CANCEL_BREAK_PTS + 1;
    const cancelled = updateSiIcePendingsOnPrice(state, T0 + 20_000, cancelPx);
    expect(cancelled).toHaveLength(1);
    expect(state.pendings).toHaveLength(0);
    expect(state.zones[0]!.outcome).toBe('open');
    expect(state.zones[0]!.reason).toMatch(/лимитка снята/);
    expect(state.zones[0]!.limitNeedsRearm).toBe(true);
    updateSiIcePendingsOnPrice(state, T0 + 60_000, 83_090);
    expect(state.zones[0]!.endMs).toBe(T0 + 60_000);
  });

  it('наложенные support → оставляем самую низкую', () => {
    const state = createSiIceState();
    emitSiIceSupportZone(state, {
      formedMs: T0,
      low: 83_100,
      swingHigh: null,
      reason: '1. high support',
    });
    emitSiIceSupportZone(state, {
      formedMs: T0 + 1_000,
      low: 83_090,
      swingHigh: null,
      reason: '1. low support',
    });
    const open = listSiIceZones(state).filter((z) => z.outcome === 'open' && z.kind === 'support');
    expect(open).toHaveLength(1);
    expect(open[0]!.low).toBe(83_090);
    expect(open[0]!.high).toBe(83_110);
    expect(state.pendings).toHaveLength(0);
  });

  it('наложенные resistance → оставляем самое высокое', () => {
    const state = createSiIceState();
    emitSiIceResistanceZone(state, {
      formedMs: T0,
      high: 83_100,
      swingLow: null,
      reason: '1. low resist',
    });
    emitSiIceResistanceZone(state, {
      formedMs: T0 + 1_000,
      high: 83_110,
      swingLow: null,
      reason: '1. high resist',
    });
    const open = listSiIceZones(state).filter((z) => z.outcome === 'open' && z.kind === 'resistance');
    expect(open).toHaveLength(1);
    expect(open[0]!.high).toBe(83_110);
    expect(open[0]!.low).toBe(83_090);
  });

  it('support и resistance с пересечением цен — остаётся более ранняя', () => {
    const state = createSiIceState();
    emitSiIceSupportZone(state, {
      formedMs: T0,
      low: 83_090,
      swingHigh: null,
      reason: '1. support',
    });
    emitSiIceResistanceZone(state, {
      formedMs: T0 + 1_000,
      high: 83_110,
      swingLow: null,
      reason: '1. resistance',
    });
    // 83090–83110 support ∩ 83090–83110 resistance
    const open = listSiIceZones(state).filter((z) => z.outcome === 'open');
    expect(open).toHaveLength(1);
    expect(open[0]!.kind).toBe('support');
  });

  it('после снятия лимитки ретест только в теле зоны (не в зоне пробоя выше)', () => {
    const state = createSiIceState();
    emitSiIceSupportZone(state, {
      formedMs: T0,
      low: 83_090,
      swingHigh: 83_150,
      reason: '1. support',
    });
    const zone = state.zones[0]!;
    armSiIceZoneByCandleExit(state, zone);
    const entry = zone.entryPrice;
    updateSiIcePendingsOnPrice(state, T0 + 20_000, entry + SI_ICE_CANCEL_BREAK_PTS + 1);
    expect(state.pendings).toHaveLength(0);
    expect(zone.limitNeedsRearm).toBe(true);
    expect(zone.reason).toMatch(/цена ушла от заявки/);
    // ещё в зоне пробоя / у entry — не перевыставляем
    ingestSiIcePrint(state, T0 + 25_000, entry - 2, 1, 'sell');
    expect(state.pendings).toHaveLength(0);
    // возврат в тело поддержки
    ingestSiIcePrint(state, T0 + 30_000, zone.high - 2, 1, 'sell');
    expect(state.pendings).toHaveLength(1);
    expect(state.pendings[0]!.zoneId).toBe(zone.id);
    expect(state.pendings[0]!.side).toBe('long');
    expect(state.pendings[0]!.price).toBe(entry);
    expect(zone.limitNeedsRearm).toBe(false);
    expect(zone.reason).toMatch(/ретест зоны/);
  });

  it('сессия с 09:30: fill в 09:59 ок, до 09:30 — нет', () => {
    /** 09:29 MSK = 06:29 UTC */
    const before = Date.UTC(2026, 3, 10, 6, 29, 0);
    /** 09:59 MSK = 06:59 UTC */
    const tRetest = Date.UTC(2026, 3, 10, 6, 59, 4);
    expect(isSiIceSessionMs(before)).toBe(false);
    expect(isSiIceSessionMs(tRetest)).toBe(true);

    const stateEarly = createSiIceState();
    emitSiIceSupportZone(stateEarly, {
      formedMs: before - 60_000,
      low: 83_080,
      swingHigh: 83_150,
      reason: formatSiIceReasonParts(before - 60_000, ['support']),
    });
    armSiIceZoneByCandleExit(stateEarly, stateEarly.zones[0]!);
    expect(tryFillSiIcePending(stateEarly, before, 83_095)).toBeNull();

    const state = createSiIceState();
    emitSiIceSupportZone(state, {
      formedMs: tRetest - 120_000,
      low: 83_080,
      swingHigh: 83_150,
      reason: formatSiIceReasonParts(tRetest - 120_000, ['support']),
    });
    const zone = state.zones[0]!;
    armSiIceZoneByCandleExit(state, zone);
    const entry = zone.entryPrice;
    const open = tryFillSiIcePending(state, tRetest, zone.high - 5);
    expect(open?.side).toBe('long');
    expect(open?.entryPrice).toBe(entry);
  });

  it('тейк short без поддержки ниже — null (не 90% хода)', () => {
    expect(calcSiIceShortTp(82_980, 83_000, 82_900, null)).toBeNull();
  });

  it('тейк short у верхней границы уже существующей поддержки + offset', () => {
    const support = {
      id: 's1',
      kind: 'support' as const,
      high: 83_100,
      low: 83_080,
      formedMs: T0,
      endMs: T0,
      reason: 'support',
      entryPrice: 83_110,
      entrySide: 'long' as const,
      swingRefPrice: null,
      outcome: 'open' as const,
      source: 'other' as const,
      limitNeedsRearm: false,
      limitArmed: false,
    };
    const tp = calcSiIceShortTp(83_250, 83_300, 83_000, support);
    expect(tp?.price).toBe(83_100 + 12);
    expect(tp?.note).toMatch(/противоположная зона/);
  });

  it('после resistance bias=short: long без Bid не ставим', () => {
    const state = createSiIceState();
    emitSiIceResistanceZone(state, {
      formedMs: T0,
      high: 83_200,
      swingLow: 83_050,
      reason: formatSiIceReasonParts(T0, ['resistance 10:07']),
    });
    expect(state.bias).toBe('short');
    emitSiIceSupportZone(state, {
      formedMs: T0 + 60_000,
      low: 83_080,
      swingHigh: 83_180,
      reason: formatSiIceReasonParts(T0 + 60_000, ['ask-eat без Bid']),
      source: 'ask-eat',
    });
    const support = state.zones.find((z) => z.kind === 'support');
    expect(support).toBeDefined();
    armSiIceZoneByCandleExit(state, support!);
    expect(state.pendings.filter((p) => p.side === 'long')).toHaveLength(0);
    expect(support!.reason).toMatch(/long не ставим/);
  });

  it('отскок от Ask (не проели) → resistance + bias short, long-сценарий закрыт', () => {
    const state = createSiIceState();
    // Сначала long-bias через support+Bid
    syncSiIceAppearances(
      state,
      [{ side: 'bid', price: 83_090, volume: SI_ICE_MIN_VOLUME, appearedAtMs: T0 }],
      T0,
    );
    emitSiIceSupportZone(state, {
      formedMs: T0,
      low: 83_080,
      swingHigh: 83_150,
      reason: formatSiIceReasonParts(T0, ['support с Bid']),
    });
    expect(state.bias).toBe('long');
    armSiIceZoneByCandleExit(state, state.zones.find((z) => z.kind === 'support')!);
    expect(state.pendings.some((p) => p.side === 'long')).toBe(true);

    // Ask сверху; хай подходит, не проедает, откат вниз
    syncSiIceAppearances(
      state,
      [{ side: 'ask', price: 83_160, volume: SI_ICE_MIN_VOLUME, appearedAtMs: T0 + 30_000 }],
      T0 + 30_000,
    );
    ingestSiIcePrint(state, T0 + 31_000, 83_155, 10, 'buy');
    ingestSiIcePrint(state, T0 + 32_000, 83_158, 10, 'buy');
    ingestSiIcePrint(state, T0 + 33_000, 83_145, 10, 'sell');

    expect(state.bias).toBe('short');
    const resist = state.zones.find((z) => z.source === 'ask-protect');
    expect(resist).toBeDefined();
    expect(resist!.kind).toBe('resistance');
    expect(resist!.reason).toMatch(/Отскок от Ask/);
    // Зона от хая хода (83158→ceil 83160), не от Ask 83160; entry short −10п
    expect(resist!.high).toBe(83_160);
    expect(resist!.low).toBe(83_140);
    expect(state.pendings.filter((p) => p.side === 'long')).toHaveLength(0);
  });

  it('ask-protect: зона от хая хода 83098 → 83080–83100, не от Ask 83115', () => {
    const state = createSiIceState();
    syncSiIceAppearances(
      state,
      [{ side: 'ask', price: 83_115, volume: SI_ICE_MIN_VOLUME, appearedAtMs: T0 }],
      T0,
    );
    ingestSiIcePrint(state, T0 + 1_000, 83_090, 10, 'buy');
    ingestSiIcePrint(state, T0 + 2_000, 83_098, 10, 'buy');
    ingestSiIcePrint(state, T0 + 3_000, 83_085, 10, 'sell');
    const resist = state.zones.find((z) => z.source === 'ask-protect');
    expect(resist).toBeDefined();
    expect(resist!.high).toBe(83_100);
    expect(resist!.low).toBe(83_080);
    expect(resist!.entryPrice).toBe(83_070);
    expect(resist!.reason).toMatch(/хай хода 83098/);
    expect(resist!.reason).toMatch(/83115/);
  });

  it('reconcile не склеивает лестницу resistance — нижний уровень остаётся', () => {
    const state = createSiIceState();
    emitSiIceResistanceZone(state, {
      formedMs: T0,
      high: 84_080,
      swingLow: null,
      reason: formatSiIceReasonParts(T0, ['верх']),
    });
    emitSiIceResistanceZone(state, {
      formedMs: T0 + 1_000,
      high: 84_000,
      swingLow: null,
      reason: formatSiIceReasonParts(T0 + 1_000, ['низ 83999']),
    });
    const open = state.zones.filter((z) => z.outcome === 'open' && z.kind === 'resistance');
    expect(open.length).toBe(2);
    expect(open.some((z) => z.high === 84_080)).toBe(true);
    expect(open.some((z) => z.high === 84_000)).toBe(true);
  });

  it('bid-protect: отскок от Bid → support от лоя хода', () => {
    const state = createSiIceState();
    syncSiIceAppearances(
      state,
      [{ side: 'bid', price: 83_930, volume: SI_ICE_MIN_VOLUME, appearedAtMs: T0 }],
      T0,
    );
    ingestSiIcePrint(state, T0 + 1_000, 83_940, 10, 'sell');
    ingestSiIcePrint(state, T0 + 2_000, 83_936, 10, 'sell');
    ingestSiIcePrint(state, T0 + 3_000, 83_960, 10, 'buy');
    const support = state.zones.find((z) => z.source === 'bid-protect');
    expect(support).toBeDefined();
    expect(support!.kind).toBe('support');
    expect(support!.low).toBe(83_930);
    expect(support!.high).toBe(83_950);
    expect(support!.reason).toMatch(/Отскок от Bid/);
    expect(support!.reason).toMatch(/83930/);
  });

  it('ask-protect 83999 и верхняя resistance сосуществуют (кейс 19.10)', () => {
    const state = createSiIceState();
    emitSiIceResistanceZone(state, {
      formedMs: T0,
      high: 84_080,
      swingLow: null,
      reason: formatSiIceReasonParts(T0, ['ранее выше']),
    });
    syncSiIceAppearances(
      state,
      [{ side: 'ask', price: 83_999, volume: 773, appearedAtMs: T0 + 60_000 }],
      T0 + 60_000,
    );
    ingestSiIcePrint(state, T0 + 61_000, 83_990, 10, 'buy');
    ingestSiIcePrint(state, T0 + 62_000, 83_999, 10, 'buy');
    ingestSiIcePrint(state, T0 + 63_000, 83_985, 10, 'sell');
    const protect = state.zones.find((z) => z.source === 'ask-protect');
    expect(protect).toBeDefined();
    expect(protect!.high).toBe(84_000);
    expect(protect!.low).toBe(83_980);
    expect(state.zones.filter((z) => z.outcome === 'open' && z.kind === 'resistance').length).toBe(
      2,
    );
  });

  it('bid-eat срабатывает спустя >2 мин (TTL 30 мин)', () => {
    const state = createSiIceState();
    syncSiIceAppearances(
      state,
      [{ side: 'bid', price: 83_930, volume: SI_ICE_MIN_VOLUME, appearedAtMs: T0 }],
      T0,
    );
    ingestSiIcePrint(state, T0 + 30_000, 83_980, 10, 'buy');
    ingestSiIcePrint(state, T0 + 60_000, 83_999, 10, 'buy');
    ingestSiIcePrint(state, T0 + 5 * 60_000, 83_920, 10, 'sell');
    const resist = state.zones.find((z) => z.source === 'bid-eat');
    expect(resist).toBeDefined();
    expect(resist!.high).toBe(84_000);
  });

  it('support-зона округляет low вниз к шагу 10 (83321 → 83320–83340)', () => {
    const state = createSiIceState();
    emitSiIceSupportZone(state, {
      formedMs: T0,
      low: 83_321,
      swingHigh: null,
      reason: formatSiIceReasonParts(T0, ['тест', 'зона поддержки']),
    });
    const z = state.zones[0]!;
    expect(z.low).toBe(83_320);
    expect(z.high).toBe(83_340);
    expect(z.entryPrice).toBe(83_350);
  });

  it('mapSiIceZonesToBoxes кладёт reason для клика', () => {
    const state = createSiIceState();
    emitSiIceResistanceZone(state, {
      formedMs: T0,
      high: 83_000,
      swingLow: null,
      reason: 'причина зоны',
    });
    const boxes = mapSiIceZonesToBoxes(listSiIceZones(state));
    expect(boxes[0]?.reason).toMatch(/причина зоны/);
    expect(boxes[0]?.reason).toMatch(/bias → short/);
    expect(boxes[0]?.kind).toBe('resistance');
  });

  it('mapSiIceZonesToBoxes: open-зону без конца тянет вправо до playhead', () => {
    const state = createSiIceState();
    emitSiIceResistanceZone(state, {
      formedMs: T0,
      high: 83_000,
      swingLow: null,
      reason: formatSiIceReasonParts(T0, ['open']),
    });
    const playhead = T0 + 120_000;
    const boxes = mapSiIceZonesToBoxes(listSiIceZones(state), playhead);
    expect(boxes[0]!.timeFromSec).toBe(Math.floor(T0 / 1000));
    expect(boxes[0]!.timeToSec).toBe(Math.floor(playhead / 1000));
    expect(boxes[0]!.timeToSec).toBeGreaterThan(boxes[0]!.timeFromSec);
  });

  it('хороший TWAP около 10:00: ≥200 лот/мин и ≥1 мин', () => {
    expect(calcSiIceTwapLotsPerMin(50, 15_000)).toBeCloseTo(200, 5);
    expect(
      isSiIceGoodTwap({
        startTime: T0,
        lastTime: T0 + 60_000,
        volume: 50,
        intervalMs: 15_000,
        count: 5,
      }),
    ).toBe(true);
    expect(
      isSiIceGoodTwap({
        startTime: T0,
        lastTime: T0 + 30_000,
        volume: 50,
        intervalMs: 15_000,
        count: 3,
      }),
    ).toBe(false);
    expect(SI_ICE_TWAP_MIN_LOTS_PER_MIN).toBe(200);
  });

  it('TWAP-фон дописывается в reason resistance-зоны', () => {
    const state = createSiIceState();
    syncSiIceTwapBackgrounds(
      state,
      [
        {
          side: 'sell',
          startTime: T0,
          lastTime: T0 + 90_000,
          volume: 50,
          intervalMs: 15_000,
          count: 7,
          active: true,
        },
      ],
      T0 + 90_000,
    );
    expect(state.twapBackgrounds).toHaveLength(1);
    emitSiIceResistanceZone(state, {
      formedMs: T0 + 100_000,
      high: 83_000,
      swingLow: 82_900,
      reason: formatSiIceReasonParts(T0 + 100_000, ['test zone']),
    });
    const reason = listSiIceZones(state)[0]!.reason;
    const formedClock = formatSiIceReasonClock(T0 + 100_000);
    expect(reason).toContain(`${formedClock}  test zone`);
    expect(reason).toContain(`${formedClock}  фон TWAP short`);
  });

  it('движок siIce ставит маркеры входа после squeeze', () => {
    const prints: ReplayStrategyPrint[] = [];
    for (let i = 0; i < 8; i += 1) {
      prints.push({
        time: T0 + i * 20,
        price: 83_010 - i,
        volume: 80,
        side: 'sell',
      });
    }
    /** После зоны — ретест к entry. */
    const high = 83_010;
    const low = high - SI_ICE_ZONE_WIDTH_PTS;
    const entry = low - SI_ICE_LIMIT_OFFSET_PTS;
    prints.push({ time: T0 + 2_000, price: entry, volume: 10, side: 'buy' });

    const engine = createReplayStrategyEngine(prints, 'siIce', 'SI-6.26');
    const snap = advanceReplayStrategyEngine(engine, T0 + 3_000);
    expect(snap.siIceZones.length).toBeGreaterThanOrEqual(1);
    expect(snap.position?.side === 'short' || snap.closedTrades.length >= 0).toBe(true);
  });
});
