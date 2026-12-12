/**
 * Аудиосигналы из CScalp / MetaScalp (`public/sounds/…`).
 * Пути относительно корня сайта (Vite `public/`).
 */

/** Звуки CScalp (`Data/Sounds`). */
export const CSCALP_SIGNAL_SOUNDS = {
  orderbookBigAmount: '/sounds/cscalp/OrderbookBigAmount_01.wav',
  orderbookHugeAmount: '/sounds/cscalp/OrderbookHugeAmount_01.wav',
  orderbookIceberg: '/sounds/cscalp/OrderbookIcebergOrder_01.wav',
  priceLevel: '/sounds/cscalp/UserSignalPriceLevel_01.wav',
  userTrade: '/sounds/cscalp/UserTrade_01.wav',
} as const;

/** Кастомные звуки айсбергов по тикеру/стороне. */
export const ICEBERG_CUSTOM_SIGNAL_SOUNDS = {
  /** CNYRUB_TOM, шорт (resting ask). */
  cnyrubTomShort: '/sounds/custom/OrderbookIceberg_CNYRUB_TOM_Ask.mp3',
  /** CNYRUB_TOM, лонг (resting bid). */
  cnyrubTomLong: '/sounds/custom/OrderbookIceberg_CNYRUB_TOM_Bid.mp3',
  /** CNY000000TOD, шорт (resting ask). */
  cnyTodShort: '/sounds/custom/OrderbookIceberg_CNY000000TOD_Ask.mp3',
  /** CNY000000TOD, лонг (resting bid). */
  cnyTodLong: '/sounds/custom/OrderbookIceberg_CNY000000TOD_Bid.mp3',
  /** CNY-12.26, шорт (resting ask). */
  cnyFutShort: '/sounds/custom/OrderbookIceberg_CNY-12.26_Ask.mp3',
  /** CNY-12.26, лонг (resting bid). */
  cnyFutLong: '/sounds/custom/OrderbookIceberg_CNY-12.26_Bid.mp3',
  /** CNYRUBF, шорт (resting ask). */
  cnyrubfShort: '/sounds/custom/OrderbookIceberg_CNYRUBF_Ask.mp3',
  /** CNYRUBF, лонг (resting bid). */
  cnyrubfLong: '/sounds/custom/OrderbookIceberg_CNYRUBF_Bid.mp3',
  /** Айс проели (уровень сняли). */
  finished: '/sounds/custom/OrderbookIceberg_Finished.mp3',
} as const;

/** Кастомные звуки плотностей по тикеру/стороне. */
export const DENSITY_CUSTOM_SIGNAL_SOUNDS = {
  /** SI-*.**, лонговая плотность (resting bid ≥ 500). */
  siLong: '/sounds/custom/OrderbookDensity_SI_Bid.mp3',
  /** SI-*.**, шортовая плотность (resting ask ≥ 500). */
  siShort: '/sounds/custom/OrderbookDensity_SI_Ask.mp3',
  /** EU-*.**, шортовая плотность (resting ask ≥ 500). */
  euShort: '/sounds/custom/OrderbookDensity_EU_Ask.mp3',
  /** Плотность проели (сделка ниже/выше уровня). */
  finished: '/sounds/custom/OrderbookIceberg_Finished.mp3',
  /** Плотность убрали (исчезла из стакана без пробоя). */
  removed: '/sounds/custom/OrderbookDensity_Removed.mp3',
} as const;

/** Звуки MetaScalp (`Resources/Sounds`). */
export const METASCALP_SIGNAL_SOUNDS = {
  adminMessage: '/sounds/metascalp/AdminMessageSound.mp3',
  alert: '/sounds/metascalp/alert.wav',
  beepBad: '/sounds/metascalp/beep_bad.wav',
  chimeUp: '/sounds/metascalp/chime_up.wav',
  ding: '/sounds/metascalp/ding.wav',
  largeAmount: '/sounds/metascalp/LargeAmountDetectedSound.wav',
  largeAmount2: '/sounds/metascalp/LargeAmount2DetectedSound.wav',
  screener: '/sounds/metascalp/ScreenerSound.wav',
  signalLevel: '/sounds/metascalp/SignalLevelTriggeredSound.wav',
  successShort: '/sounds/metascalp/success_short.wav',
  ticksLargeAmount: '/sounds/metascalp/TicksLargeAmountDetectedSound.wav',
  tradeMade: '/sounds/metascalp/TradeHasBeenMadeSound.wav',
} as const;

export type CscalpSignalSoundId = keyof typeof CSCALP_SIGNAL_SOUNDS;
export type MetascalpSignalSoundId = keyof typeof METASCALP_SIGNAL_SOUNDS;

/** Сторона айсберга в стакане (ask = шорт / продавец, bid = лонг / покупатель). */
export type IcebergSignalSide = 'bid' | 'ask';

const audioCache = new Map<string, HTMLAudioElement>();

/**
 * Bare-тикер без префикса биржи (`MOEX:CNYRUB_TOM` → `CNYRUB_TOM`).
 */
export function icebergSignalBareSymbol(symbol: string | null | undefined): string {
  const bare = String(symbol ?? '')
    .trim()
    .toUpperCase();
  return bare.includes(':') ? bare.slice(bare.lastIndexOf(':') + 1) : bare;
}

/**
 * URL звука айсберга: по умолчанию CScalp iceberg;
 * кастомные: CNYRUB_TOM, CNY000000TOD, CNY-12.26, CNYRUBF.
 */
export function resolveIcebergSignalSound(
  symbol: string | null | undefined,
  side: IcebergSignalSide | null | undefined,
): string {
  const code = icebergSignalBareSymbol(symbol);
  if (code === 'CNYRUB_TOM' && side === 'ask') {
    return ICEBERG_CUSTOM_SIGNAL_SOUNDS.cnyrubTomShort;
  }
  if (code === 'CNYRUB_TOM' && side === 'bid') {
    return ICEBERG_CUSTOM_SIGNAL_SOUNDS.cnyrubTomLong;
  }
  if (code === 'CNY000000TOD' && side === 'ask') {
    return ICEBERG_CUSTOM_SIGNAL_SOUNDS.cnyTodShort;
  }
  if (code === 'CNY000000TOD' && side === 'bid') {
    return ICEBERG_CUSTOM_SIGNAL_SOUNDS.cnyTodLong;
  }
  if (code === 'CNY-12.26' && side === 'ask') {
    return ICEBERG_CUSTOM_SIGNAL_SOUNDS.cnyFutShort;
  }
  if (code === 'CNY-12.26' && side === 'bid') {
    return ICEBERG_CUSTOM_SIGNAL_SOUNDS.cnyFutLong;
  }
  if (code === 'CNYRUBF' && side === 'ask') {
    return ICEBERG_CUSTOM_SIGNAL_SOUNDS.cnyrubfShort;
  }
  if (code === 'CNYRUBF' && side === 'bid') {
    return ICEBERG_CUSTOM_SIGNAL_SOUNDS.cnyrubfLong;
  }
  return CSCALP_SIGNAL_SOUNDS.orderbookIceberg;
}

/**
 * Уникальные URL звуков на пачку новых уровней (по сторонам).
 * Если уровней нет — общий CScalp iceberg.
 */
export function resolveIcebergSignalSoundsForLevels(
  symbol: string | null | undefined,
  levels: readonly { side: IcebergSignalSide }[],
): string[] {
  const sides = new Set<IcebergSignalSide>();
  for (const level of levels) {
    if (level.side === 'bid' || level.side === 'ask') sides.add(level.side);
  }
  if (sides.size === 0) return [CSCALP_SIGNAL_SOUNDS.orderbookIceberg];
  const sounds = new Set<string>();
  for (const side of sides) {
    sounds.add(resolveIcebergSignalSound(symbol, side));
  }
  return [...sounds];
}

/**
 * Проигрывает сигнал по URL из `public/sounds`.
 * Повторный вызов перезапускает с начала; ошибки автоплея глотаются.
 */
export function playScalpSignalSound(src: string): void {
  if (!src || typeof Audio === 'undefined') return;
  let audio = audioCache.get(src);
  if (!audio) {
    audio = new Audio(src);
    audioCache.set(src, audio);
  }
  audio.currentTime = 0;
  void audio.play().catch(() => {
    /* браузер мог заблокировать autoplay без жеста */
  });
}

/** CScalp-сигнал по id. */
export function playCscalpSignal(id: CscalpSignalSoundId): void {
  playScalpSignalSound(CSCALP_SIGNAL_SOUNDS[id]);
}

/** MetaScalp-сигнал по id. */
export function playMetascalpSignal(id: MetascalpSignalSoundId): void {
  playScalpSignalSound(METASCALP_SIGNAL_SOUNDS[id]);
}

/**
 * Звук появления айсберга с учётом тикера и стороны уровней.
 * При одновременном ask+bid на CNYRUB_TOM играет оба кастома.
 */
export function playIcebergSignal(
  symbol: string | null | undefined,
  levels: readonly { side: IcebergSignalSide }[] = [],
): void {
  for (const src of resolveIcebergSignalSoundsForLevels(symbol, levels)) {
    playScalpSignalSound(src);
  }
}

/** Звук «айс проели» (уровень исчез). */
export function playIcebergFinishedSignal(): void {
  playScalpSignalSound(ICEBERG_CUSTOM_SIGNAL_SOUNDS.finished);
}

/**
 * URL звука появления плотности: SI long/short, EU short → кастом; иначе CScalp big amount.
 */
export function resolveDensitySignalSound(
  symbol: string | null | undefined,
  side: IcebergSignalSide | null | undefined,
): string {
  const code = icebergSignalBareSymbol(symbol);
  if (/^SI-\d{1,2}\.\d{2}$/.test(code) && side === 'bid') {
    return DENSITY_CUSTOM_SIGNAL_SOUNDS.siLong;
  }
  if (/^SI-\d{1,2}\.\d{2}$/.test(code) && side === 'ask') {
    return DENSITY_CUSTOM_SIGNAL_SOUNDS.siShort;
  }
  if (/^EU-\d{1,2}\.\d{2}$/.test(code) && side === 'ask') {
    return DENSITY_CUSTOM_SIGNAL_SOUNDS.euShort;
  }
  return CSCALP_SIGNAL_SOUNDS.orderbookBigAmount;
}

/**
 * Звук появления плотности с учётом тикера и стороны.
 */
export function playDensitySignal(
  symbol: string | null | undefined,
  levels: readonly { side: IcebergSignalSide }[] = [],
): void {
  const sides = new Set<IcebergSignalSide>();
  for (const level of levels) {
    if (level.side === 'bid' || level.side === 'ask') sides.add(level.side);
  }
  if (sides.size === 0) {
    playScalpSignalSound(resolveDensitySignalSound(symbol, 'bid'));
    return;
  }
  const sounds = new Set<string>();
  for (const side of sides) {
    sounds.add(resolveDensitySignalSound(symbol, side));
  }
  for (const src of sounds) {
    playScalpSignalSound(src);
  }
}

/** Звук «плотность проели» (сделка пробила цену уровня). */
export function playDensityFinishedSignal(): void {
  playScalpSignalSound(DENSITY_CUSTOM_SIGNAL_SOUNDS.finished);
}

/**
 * Звук «плотность убрали» (исчезла из видимого стакана без пробоя цены).
 */
export function playDensityRemovedSignal(): void {
  playScalpSignalSound(DENSITY_CUSTOM_SIGNAL_SOUNDS.removed);
}

/**
 * Если среди `prices` есть цена, которой не было в `prevKeys` — один сигнал айсберга CScalp.
 * @returns актуальный набор ключей цен (для следующего вызова).
 */
export function playIcebergSignalIfNewPrices(
  prices: readonly number[],
  prevKeys: ReadonlySet<string>,
  priceKey: (price: number) => string = (price) => String(price),
  symbol?: string | null,
  side: IcebergSignalSide = 'bid',
): Set<string> {
  const next = new Set<string>();
  let appeared = false;
  for (const price of prices) {
    if (!Number.isFinite(price)) continue;
    const key = priceKey(price);
    if (!key) continue;
    next.add(key);
    if (!prevKeys.has(key)) appeared = true;
  }
  if (appeared) {
    playIcebergSignal(symbol, [{ side }]);
  }
  return next;
}
