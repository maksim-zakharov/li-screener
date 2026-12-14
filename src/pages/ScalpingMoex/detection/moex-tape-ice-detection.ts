// @ts-nocheck
import { normalizeMoexIcebergPriceKey, type MoexIcebergCandidate } from './moex-iceberg-detection';

/** Мин. объём tape-ice CNYRUB_TOM / CNY000000TOD (лоты) — паритет `ice.DefaultMinVolumeTapeCNYRUBTOM`. */
export const MOEX_TAPE_ICE_DEFAULT_MIN_VOLUME = 10_000;

/** Мин. объём tape-ice CNY-фьючерс (лоты), напр. CNY-12.26 — как CNYRUBF. */
export const MOEX_TAPE_ICE_MIN_VOLUME_CNY_FUTURE = 20_000;

/** Мин. объём tape-ice CNYRUBF (лоты). */
export const MOEX_TAPE_ICE_MIN_VOLUME_CNYRUBF = 20_000;

/** Мин. объём tape-ice ROSN / VKCO (лоты). */
export const MOEX_TAPE_ICE_MIN_VOLUME_ROSN_VKCO = 100_000;

/** Мин. объём tape-ice SI-фьючерс (лоты), напр. SI-12.26. */
export const MOEX_TAPE_ICE_MIN_VOLUME_SI_FUTURE = 500;

/** Акции Board с tape-ice от 100к лотов. */
const MOEX_TAPE_ICE_STOCK_100K = new Set(['ROSN', 'VKCO']);

/** Bare-тикер без префикса биржи (`MOEX:CNY-12.26` → `CNY-12.26`). */
export function moexTapeIceBareSymbol(symbol: string | null | undefined): string {
  const bare = String(symbol ?? '')
    .trim()
    .toUpperCase();
  return bare.includes(':') ? bare.slice(bare.lastIndexOf(':') + 1) : bare;
}

/** CNY-фьючерс вида `CNY-12.26` / `CNY-3.27`. */
export function isMoexCnyFutureTapeSymbol(symbol: string | null | undefined): boolean {
  return /^CNY-\d{1,2}\.\d{2}$/.test(moexTapeIceBareSymbol(symbol));
}

/** SI-фьючерс вида `SI-12.26` / `SI-3.27`. */
export function isMoexSiFutureTapeSymbol(symbol: string | null | undefined): boolean {
  return /^SI-\d{1,2}\.\d{2}$/.test(moexTapeIceBareSymbol(symbol));
}

/** Вечный юань CNYRUBF. */
export function isMoexCnyrubfTapeSymbol(symbol: string | null | undefined): boolean {
  return moexTapeIceBareSymbol(symbol) === 'CNYRUBF';
}

/** Спот TOD (CNY000000TOD) — tape-ice как TOM, порог 10к. */
export function isMoexCnyTodTapeSymbol(symbol: string | null | undefined): boolean {
  return moexTapeIceBareSymbol(symbol) === 'CNY000000TOD';
}

/** ROSN / VKCO — tape-ice от 100к лотов. */
export function isMoexRosnVkcoTapeSymbol(symbol: string | null | undefined): boolean {
  return MOEX_TAPE_ICE_STOCK_100K.has(moexTapeIceBareSymbol(symbol));
}

/**
 * Порог tape-ice по тикеру:
 * ROSN / VKCO → 100к, CNYRUB_TOM / CNY000000TOD → 10к, CNY-*.** / CNYRUBF → 20к, SI-*.** → 500.
 */
export function moexTapeIceMinVolume(symbol: string | null | undefined): number {
  if (isMoexRosnVkcoTapeSymbol(symbol)) return MOEX_TAPE_ICE_MIN_VOLUME_ROSN_VKCO;
  if (isMoexCnyrubfTapeSymbol(symbol)) return MOEX_TAPE_ICE_MIN_VOLUME_CNYRUBF;
  if (isMoexCnyFutureTapeSymbol(symbol)) return MOEX_TAPE_ICE_MIN_VOLUME_CNY_FUTURE;
  if (isMoexSiFutureTapeSymbol(symbol)) return MOEX_TAPE_ICE_MIN_VOLUME_SI_FUTURE;
  return MOEX_TAPE_ICE_DEFAULT_MIN_VOLUME;
}

/** Сделка для tape-ice. */
export interface MoexTapeIceTrade {
  /** Время сделки, ms */
  time: number;
  /** Цена */
  price: number;
  /** Объём (лоты) */
  volume: number;
  /** Сторона агрессора buy|sell */
  side: 'buy' | 'sell';
}

/** Активный / завершённый уровень tape-ice. */
export interface MoexTapeIceLevel {
  /** Resting-сторона: ask = поглощение покупок, bid = поглощение продаж */
  side: 'bid' | 'ask';
  /** Цена */
  price: number;
  /** Пиковый накопленный объём (high-water) */
  volume: number;
  /** Старт накопления эпизода (первая сделка на цене), ms — не момент порога */
  appearedAtMs: number;
  /** Последнее обновление, ms */
  updatedAtMs: number;
  /** Активен ли */
  active: boolean;
  /** Когда проели, ms */
  finishedAtMs?: number;
}

/**
 * Тикер с локальным tape-ice в стакане (лента, не refill/book density).
 * ROSN / VKCO (100к), CNYRUB_TOM / CNY000000TOD (10к), CNY-*.** / CNYRUBF (20к), SI-*.** (500).
 */
export function usesMoexTapeIceDetection(symbol: string | null | undefined): boolean {
  const code = moexTapeIceBareSymbol(symbol);
  return (
    isMoexRosnVkcoTapeSymbol(code) ||
    code === 'CNYRUB_TOM' ||
    isMoexCnyTodTapeSymbol(code) ||
    isMoexCnyFutureTapeSymbol(code) ||
    isMoexCnyrubfTapeSymbol(code) ||
    isMoexSiFutureTapeSymbol(code)
  );
}

/**
 * Ключ цены для накопления (как PriceKey на бэке, без лишних нулей).
 */
export function moexTapeIcePriceKey(price: number): string {
  const normalized = normalizeMoexIcebergPriceKey(price);
  if (!Number.isFinite(normalized)) return '';
  if (Number.isInteger(normalized)) return String(normalized);
  return String(normalized);
}

function levelKey(side: 'bid' | 'ask', price: number): string {
  return `${side}|${moexTapeIcePriceKey(price)}`;
}

/**
 * Tape-ice по ленте: накопление в одну сторону по одной цене.
 *
 * buy @ P ≥ min → ask-ice (айс покупок).
 * sell @ P ≥ min → bid-ice (айс продаж).
 * Инвалидация ask @ P: buy выше P ИЛИ sell @ P и выше.
 * Инвалидация bid @ P: sell ниже P ИЛИ buy @ P и ниже.
 * Сброс накопления даже до порога min. Без тайм-окна.
 */
export class MoexTapeIceTracker {
  private minVolume: number;
  private buyQty = new Map<string, number>();
  private sellQty = new Map<string, number>();
  /** Время первой buy-сделки текущего накопления по цене */
  private buyStartedAtMs = new Map<string, number>();
  /** Время первой sell-сделки текущего накопления по цене */
  private sellStartedAtMs = new Map<string, number>();
  private levels = new Map<string, MoexTapeIceLevel>();

  constructor(minVolume: number = MOEX_TAPE_ICE_DEFAULT_MIN_VOLUME) {
    this.minVolume = minVolume > 0 ? minVolume : MOEX_TAPE_ICE_DEFAULT_MIN_VOLUME;
  }

  /**
   * Обновляет порог (настройки тикера).
   */
  setMinVolume(minVolume: number): void {
    this.minVolume = minVolume > 0 ? minVolume : MOEX_TAPE_ICE_DEFAULT_MIN_VOLUME;
  }

  /**
   * Сброс дня / смены тикера.
   */
  reset(): void {
    this.buyQty.clear();
    this.sellQty.clear();
    this.buyStartedAtMs.clear();
    this.sellStartedAtMs.clear();
    this.levels.clear();
  }

  /**
   * Обрабатывает сделку ленты.
   * @returns true, если набор активных уровней изменился
   */
  onTrade(trade: MoexTapeIceTrade): boolean {
    const side = trade.side === 'sell' ? 'sell' : trade.side === 'buy' ? 'buy' : null;
    if (!side || !(trade.price > 0) || !(trade.volume > 0) || !(trade.time > 0)) {
      return false;
    }
    const before = this.activeFingerprint();
    if (side === 'buy') {
      // прокол вверх + противоположная сторона снимает bid @ P и выше
      this.finishAskBelow(trade.price, trade.time);
      this.finishBidAtOrAbove(trade.price, trade.time);
      this.accumulateBuy(trade.price, trade.volume, trade.time);
    } else {
      // прокол вниз + противоположная сторона снимает ask @ P и ниже
      this.finishBidAbove(trade.price, trade.time);
      this.finishAskAtOrBelow(trade.price, trade.time);
      this.accumulateSell(trade.price, trade.volume, trade.time);
    }
    return this.activeFingerprint() !== before;
  }

  /**
   * Активные уровни (для подсветки стакана).
   */
  getActiveLevels(): MoexTapeIceLevel[] {
    const out: MoexTapeIceLevel[] = [];
    for (const level of this.levels.values()) {
      if (level.active) out.push({ ...level });
    }
    return out;
  }

  /**
   * Активные + завершённые за день (график / реплей).
   */
  getDayLevels(): MoexTapeIceLevel[] {
    return [...this.levels.values()].map((level) => ({ ...level }));
  }

  /**
   * Кандидаты в формате карточек айсберга / `icebergPrices`.
   */
  getCandidates(): MoexIcebergCandidate[] {
    return this.getActiveLevels().map((level) => ({
      price: level.price,
      visibleVolume: 0,
      peakVisibleVolume: level.volume,
      clusterVolume: level.volume,
      estimatedFullVolume: level.volume,
      percentFilled: 100,
      lastTradeTime: level.updatedAtMs,
      refillCount: 0,
      side: level.side,
    }));
  }

  private accumulateBuy(price: number, volume: number, nowMs: number): void {
    const priceKey = moexTapeIcePriceKey(price);
    if (!priceKey) return;
    const prev = this.buyQty.get(priceKey) ?? 0;
    if (!(prev > 0)) this.buyStartedAtMs.set(priceKey, nowMs);
    const total = prev + volume;
    this.buyQty.set(priceKey, total);
    if (total < this.minVolume) return;
    const startedAt = this.buyStartedAtMs.get(priceKey) ?? nowMs;
    this.upsertActive('ask', price, total, nowMs, startedAt);
  }

  private accumulateSell(price: number, volume: number, nowMs: number): void {
    const priceKey = moexTapeIcePriceKey(price);
    if (!priceKey) return;
    const prev = this.sellQty.get(priceKey) ?? 0;
    if (!(prev > 0)) this.sellStartedAtMs.set(priceKey, nowMs);
    const total = prev + volume;
    this.sellQty.set(priceKey, total);
    if (total < this.minVolume) return;
    const startedAt = this.sellStartedAtMs.get(priceKey) ?? nowMs;
    this.upsertActive('bid', price, total, nowMs, startedAt);
  }

  private upsertActive(
    side: 'bid' | 'ask',
    price: number,
    volume: number,
    nowMs: number,
    startedAtMs: number,
  ): void {
    const key = levelKey(side, price);
    const existing = this.levels.get(key);
    const appearedAtMs = startedAtMs > 0 ? startedAtMs : nowMs;
    if (!existing) {
      this.levels.set(key, {
        side,
        price,
        volume,
        appearedAtMs,
        updatedAtMs: nowMs,
        active: true,
      });
      return;
    }
    if (existing.active) {
      if (volume > existing.volume) existing.volume = volume;
      existing.updatedAtMs = nowMs;
      return;
    }
    this.archiveFinished(key, existing);
    this.levels.set(key, {
      side,
      price,
      volume,
      appearedAtMs,
      updatedAtMs: nowMs,
      active: true,
    });
  }

  /** Buy выше P — снимает ask / buyQty на ценах < tradePrice. */
  private finishAskBelow(tradePrice: number, nowMs: number): void {
    this.finishAsks(tradePrice, nowMs, /* inclusive */ false);
  }

  /** Sell @ P и выше — снимает ask / buyQty на ценах ≤ tradePrice. */
  private finishAskAtOrBelow(tradePrice: number, nowMs: number): void {
    this.finishAsks(tradePrice, nowMs, /* inclusive */ true);
  }

  /** Sell ниже P — снимает bid / sellQty на ценах > tradePrice. */
  private finishBidAbove(tradePrice: number, nowMs: number): void {
    this.finishBids(tradePrice, nowMs, /* inclusive */ false);
  }

  /** Buy @ P и ниже — снимает bid / sellQty на ценах ≥ tradePrice. */
  private finishBidAtOrAbove(tradePrice: number, nowMs: number): void {
    this.finishBids(tradePrice, nowMs, /* inclusive */ true);
  }

  private finishAsks(tradePrice: number, nowMs: number, inclusive: boolean): void {
    for (const [key, existing] of [...this.levels.entries()]) {
      if (!existing.active || existing.side !== 'ask') continue;
      const hit = inclusive ? existing.price <= tradePrice : existing.price < tradePrice;
      if (hit) this.finishActive(key, existing, nowMs);
    }
    for (const priceKey of [...this.buyQty.keys()]) {
      const price = Number(priceKey);
      if (!Number.isFinite(price)) continue;
      const hit = inclusive ? price <= tradePrice : price < tradePrice;
      if (hit) {
        this.buyQty.delete(priceKey);
        this.buyStartedAtMs.delete(priceKey);
      }
    }
  }

  private finishBids(tradePrice: number, nowMs: number, inclusive: boolean): void {
    for (const [key, existing] of [...this.levels.entries()]) {
      if (!existing.active || existing.side !== 'bid') continue;
      const hit = inclusive ? existing.price >= tradePrice : existing.price > tradePrice;
      if (hit) this.finishActive(key, existing, nowMs);
    }
    for (const priceKey of [...this.sellQty.keys()]) {
      const price = Number(priceKey);
      if (!Number.isFinite(price)) continue;
      const hit = inclusive ? price >= tradePrice : price > tradePrice;
      if (hit) {
        this.sellQty.delete(priceKey);
        this.sellStartedAtMs.delete(priceKey);
      }
    }
  }

  private finishActive(key: string, existing: MoexTapeIceLevel, nowMs: number): void {
    if (!existing.active) return;
    existing.updatedAtMs = nowMs;
    existing.active = false;
    existing.finishedAtMs = nowMs;
    this.archiveFinished(key, existing);
    this.levels.delete(key);
    const priceKey = moexTapeIcePriceKey(existing.price);
    if (existing.side === 'ask') {
      this.buyQty.delete(priceKey);
      this.buyStartedAtMs.delete(priceKey);
    } else {
      this.sellQty.delete(priceKey);
      this.sellStartedAtMs.delete(priceKey);
    }
  }

  private archiveFinished(activeKey: string, finished: MoexTapeIceLevel): void {
    const archiveKey = `${activeKey}|${finished.appearedAtMs}`;
    this.levels.set(archiveKey, { ...finished, active: false });
  }

  private activeFingerprint(): string {
    return this.getActiveLevels()
      .map((level) => `${level.side}|${level.price}|${level.volume}|${level.appearedAtMs}`)
      .sort()
      .join(';');
  }
}
