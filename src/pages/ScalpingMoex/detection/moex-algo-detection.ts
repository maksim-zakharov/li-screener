// @ts-nocheck
/** Сделка для детекции алгоса. */
export interface MoexAlgoTrade {
  /** Время сделки, ms */
  time: number;
  /** Объём */
  volume: number;
  /** Сторона */
  side: 'buy' | 'sell';
}

/** Активный паттерн алгоса. */
export interface MoexAlgoPattern {
  /** Объём сделок в серии */
  volume: number;
  /** Сторона */
  side: 'buy' | 'sell';
  /** Интервал между сделками, ms */
  intervalMs: number;
  /** Число сделок в серии */
  count: number;
  /** Время первой сделки, ms */
  startTime: number;
  /** Время последней сделки, ms */
  lastTime: number;
  /** Идёт ли серия сейчас (false — остановился после debounce) */
  active: boolean;
  /**
   * Wall-clock ms, когда хук впервые увидел текущий lastTime.
   * Для прогрессбара и active: exchange timestamp может отставать на 1–2 с.
   */
  observedAtMs?: number;
}

/** Параметры детекции алгоса. */
export interface MoexAlgoDetectionOptions {
  /** Допуск отклонения интервала, ms */
  toleranceMs?: number;
  /** Мин. число клипов в серии (черновик; подтверждение — отдельно по count) */
  minLength?: number;
  /** Мин. объём сделки */
  minVolume?: number;
  /**
   * Мин. длительность серии, ms (lastTime − startTime).
   * 0 / не задано — без порога.
   */
  minDurationMs?: number;
  /** После скольких интервалов без сделки паттерн считается остановленным */
  debounceMultiplier?: number;
  /** Мин. период между клипами, ms (защита от дублей) */
  minIntervalMs?: number;
  /**
   * Мин. доля заполненных слотов на активном отрезке (0..1).
   * Дыры в сетке допускаются без лимита «макс. пропусков» — режет только редкий шум.
   */
  minFillRate?: number;
  /**
   * Макс. пауза между принтами одной стороны, чтобы склеить их в один клип, ms.
   * Одна агрессивная заявка разлетается по стакану на несколько принтов с одним timestamp;
   * без склейки детектор цепляет объём встречной пассивной заявки, а не самого алгоса.
   * 0 — без склейки (каждый принт = клип).
   */
  clipGapMs?: number;
  /**
   * Относительный допуск по объёму клипа (0..1) для группировки в одну серию.
   * Остаток после округления (2621 vs 2622) не должен разрывать серию.
   */
  volumeTolerance?: number;
  /** «Сейчас» для тестов, ms */
  nowMs?: number;
}

export const MOEX_ALGO_DEFAULT_TOLERANCE_MS = 150;
/** Мин. число клипов для черновика TWAP (серый в UI). */
export const MOEX_ALGO_DEFAULT_MIN_LENGTH = 2;
/** Мин. число клипов для подтверждённого TWAP (цвет стороны). */
export const MOEX_ALGO_DEFAULT_CONFIRMED_LENGTH = 4;
/** Мин. объём агрегата (клипа) для детекции. */
export const MOEX_ALGO_DEFAULT_MIN_VOLUME = 10;
/** Окно «ещё жив» после lastTime для подтверждённого TWAP (в интервалах). */
export const MOEX_ALGO_DEFAULT_DEBOUNCE_MULTIPLIER = 3;
/**
 * Окно ожидания следующего удара для черновика (в интервалах).
 * Нет удара через тот же тайминг → неактивен и уходит из списка.
 */
export const MOEX_ALGO_DRAFT_DEBOUNCE_MULTIPLIER = 1;
export const MOEX_ALGO_DEFAULT_MIN_INTERVAL_MS = 200;
export const MOEX_ALGO_DEFAULT_MIN_FILL_RATE = 0.35;
export const MOEX_ALGO_DEFAULT_CLIP_GAP_MS = 50;
export const MOEX_ALGO_DEFAULT_VOLUME_TOLERANCE = 0.02;
/**
 * Окно хранения клипов для детекции, ms.
 * 15 мин — хватает на редкий интервал ~2 мин × confirmedLength=4 с запасом на пропуски.
 * Длинные серии живут в session (mergeMoexAlgoSession), не в буфере клипов.
 */
export const MOEX_ALGO_DETECTION_WINDOW_MS = 15 * 60_000;
/** Жёсткий потолок клипов в буфере детекции. */
export const MOEX_ALGO_CLIP_BUFFER_MAX = 20_000;

/**
 * Подтверждённый TWAP (не черновик): count ≥ confirmedLength.
 */
export function isMoexAlgoPatternConfirmed(
  pattern: Pick<MoexAlgoPattern, 'count'>,
  confirmedLength: number = MOEX_ALGO_DEFAULT_CONFIRMED_LENGTH,
): boolean {
  const threshold =
    Number.isFinite(confirmedLength) && confirmedLength > 0
      ? Math.floor(confirmedLength)
      : MOEX_ALGO_DEFAULT_CONFIRMED_LENGTH;
  return pattern.count >= threshold;
}

/**
 * Множитель debounce: черновик ждёт 1 следующий слот, подтверждённый — полный debounce.
 */
export function resolveMoexAlgoDebounceMultiplier(
  pattern: Pick<MoexAlgoPattern, 'count'>,
  confirmedDebounceMultiplier: number = MOEX_ALGO_DEFAULT_DEBOUNCE_MULTIPLIER,
): number {
  if (isMoexAlgoPatternConfirmed(pattern)) {
    return confirmedDebounceMultiplier > 0
      ? confirmedDebounceMultiplier
      : MOEX_ALGO_DEFAULT_DEBOUNCE_MULTIPLIER;
  }
  return MOEX_ALGO_DRAFT_DEBOUNCE_MULTIPLIER;
}

/**
 * Жива ли серия сейчас (lastTime + interval × debounce).
 * Черновик гаснет после одного пропущенного тайминга.
 */
export function isMoexAlgoPatternLive(
  pattern: Pick<MoexAlgoPattern, 'lastTime' | 'intervalMs' | 'count'>,
  nowMs: number = Date.now(),
  confirmedDebounceMultiplier: number = MOEX_ALGO_DEFAULT_DEBOUNCE_MULTIPLIER,
): boolean {
  if (!(pattern.lastTime > 0) || !(pattern.intervalMs > 0)) return false;
  const mult = resolveMoexAlgoDebounceMultiplier(pattern, confirmedDebounceMultiplier);
  return nowMs <= pattern.lastTime + pattern.intervalMs * mult;
}

/**
 * Что оставляем в списке TWAP: подтверждённые всегда; черновики — только пока ждут следующий удар.
 */
export function shouldKeepMoexAlgoPatternInList(
  pattern: Pick<MoexAlgoPattern, 'lastTime' | 'intervalMs' | 'count' | 'active'>,
  nowMs?: number,
  confirmedDebounceMultiplier: number = MOEX_ALGO_DEFAULT_DEBOUNCE_MULTIPLIER,
): boolean {
  if (isMoexAlgoPatternConfirmed(pattern)) return true;
  if (nowMs != null && Number.isFinite(nowMs)) {
    return isMoexAlgoPatternLive(pattern, nowMs, confirmedDebounceMultiplier);
  }
  return pattern.active === true;
}

/** Состояние инкрементальной склейки клипов для детекции алгоса. */
export interface MoexAlgoClipBufferState {
  /** Закрытые клипы по возрастанию time */
  clips: MoexAlgoTrade[];
  /** Открытый клип (ещё может доклеиваться) */
  open: MoexAlgoTrade | null;
  /** Время последнего принта в open */
  openLastPrintTime: number;
}

/**
 * Создаёт пустой буфер клипов для детекции алгоса.
 */
export function createMoexAlgoClipBuffer(): MoexAlgoClipBufferState {
  return {
    clips: [],
    open: null,
    openLastPrintTime: Number.NEGATIVE_INFINITY,
  };
}

/**
 * Добавляет принт в буфер: склеивает в клип (gapMs), выкидывает клипы старше windowMs.
 */
export function pushMoexAlgoPrint(
  state: MoexAlgoClipBufferState,
  print: MoexAlgoTrade,
  options: {
    /** Пауза склейки принтов в клип, ms */
    gapMs?: number;
    /** Окно хранения клипов, ms */
    windowMs?: number;
    /** Макс. число закрытых клипов */
    maxClips?: number;
  } = {},
): void {
  if (
    !(Number.isFinite(print.time) && Number.isFinite(print.volume) && print.volume > 0 && (print.side === 'buy' || print.side === 'sell'))
  ) {
    return;
  }

  const gapMs = options.gapMs ?? MOEX_ALGO_DEFAULT_CLIP_GAP_MS;
  const windowMs = options.windowMs ?? MOEX_ALGO_DETECTION_WINDOW_MS;
  const maxClips = options.maxClips ?? MOEX_ALGO_CLIP_BUFFER_MAX;

  if (state.open && state.open.side === print.side && gapMs > 0 && print.time - state.openLastPrintTime <= gapMs) {
    state.open.volume += print.volume;
    state.openLastPrintTime = print.time;
  } else {
    if (state.open) {
      state.clips.push(state.open);
    }
    state.open = { time: print.time, volume: print.volume, side: print.side };
    state.openLastPrintTime = print.time;
  }

  const cutoff = print.time - windowMs;
  let drop = 0;
  while (drop < state.clips.length && state.clips[drop]!.time < cutoff) {
    drop += 1;
  }
  if (drop > 0) {
    state.clips.splice(0, drop);
  }
  if (state.clips.length > maxClips) {
    state.clips.splice(0, state.clips.length - maxClips);
  }
}

/**
 * Снимок клипов для детекции (закрытые + открытый).
 */
export function snapshotMoexAlgoClips(state: MoexAlgoClipBufferState): MoexAlgoTrade[] {
  if (!state.open) {
    return state.clips.slice();
  }
  return [...state.clips, { ...state.open }];
}

/**
 * Склеивает принты одной стороны с паузой ≤ gapMs в один клип (суммарный объём, время первого принта).
 * Alor в alltrades не отдаёт id заявки (`orderno: 0`), поэтому клип восстанавливается только по времени.
 * Вход должен быть отсортирован по времени.
 */
export function aggregateMoexAlgoClips(sortedTrades: readonly MoexAlgoTrade[], gapMs: number): MoexAlgoTrade[] {
  if (!(gapMs > 0)) {
    return [...sortedTrades];
  }

  const clips: MoexAlgoTrade[] = [];
  let lastPrintTime = Number.NEGATIVE_INFINITY;
  for (const trade of sortedTrades) {
    const current = clips[clips.length - 1];
    if (current && current.side === trade.side && trade.time - lastPrintTime <= gapMs) {
      current.volume += trade.volume;
    } else {
      clips.push({ time: trade.time, volume: trade.volume, side: trade.side });
    }
    lastPrintTime = trade.time;
  }
  return clips;
}

/**
 * Детекция алгоса: одинаковый объём клипа + сторона на регулярной временной сетке.
 * Принты одного матчинга сначала склеиваются в клип (clipGapMs), затем клипы группируются
 * по стороне и объёму с допуском volumeTolerance. Клипы другого объёма между слотами игнорируются.
 * Пропуски слотов не лимитируются числом — активный кусок режется по minFillRate.
 */
export function detectMoexAlgoPatterns(trades: MoexAlgoTrade[], options: MoexAlgoDetectionOptions = {}): MoexAlgoPattern[] {
  const toleranceMs = options.toleranceMs ?? MOEX_ALGO_DEFAULT_TOLERANCE_MS;
  const minLength = options.minLength ?? MOEX_ALGO_DEFAULT_MIN_LENGTH;
  const minVolume = options.minVolume ?? MOEX_ALGO_DEFAULT_MIN_VOLUME;
  const minDurationMs =
    options.minDurationMs != null && Number.isFinite(options.minDurationMs) && options.minDurationMs > 0
      ? options.minDurationMs
      : 0;
  const debounceMultiplier = options.debounceMultiplier ?? MOEX_ALGO_DEFAULT_DEBOUNCE_MULTIPLIER;
  const minIntervalMs = options.minIntervalMs ?? MOEX_ALGO_DEFAULT_MIN_INTERVAL_MS;
  const minFillRate = options.minFillRate ?? MOEX_ALGO_DEFAULT_MIN_FILL_RATE;
  const clipGapMs = options.clipGapMs ?? MOEX_ALGO_DEFAULT_CLIP_GAP_MS;
  const volumeTolerance = options.volumeTolerance ?? MOEX_ALGO_DEFAULT_VOLUME_TOLERANCE;
  const nowMs = options.nowMs ?? Date.now();

  const sortedPrints = [...trades]
    .filter(
      (trade) =>
        Number.isFinite(trade.time) && Number.isFinite(trade.volume) && trade.volume > 0 && (trade.side === 'buy' || trade.side === 'sell'),
    )
    .sort((a, b) => a.time - b.time);

  // minVolume применяется к клипу, а не к принту: мелкие принты могут быть частью крупного клипа.
  const clips = aggregateMoexAlgoClips(sortedPrints, clipGapMs).filter((clip) => clip.volume >= minVolume);

  const patterns: MoexAlgoPattern[] = [];
  for (const groupTrades of groupClipsByVolume(clips, volumeTolerance)) {
    for (const pattern of extractActiveAlgoPatterns(
      groupTrades,
      toleranceMs,
      minLength,
      debounceMultiplier,
      minIntervalMs,
      minFillRate,
      nowMs,
    )) {
      if (minDurationMs > 0 && pattern.lastTime - pattern.startTime < minDurationMs) continue;
      patterns.push(pattern);
    }
  }

  return consolidateMoexAlgoPatterns(patterns).sort((a, b) => a.startTime - b.startTime);
}

/** Поля настроек тикера, влияющие на детекцию TWAP. */
export interface MoexAlgoSettingsLike {
  /** Мин. объём клипа (лоты; 0 — без порога) */
  algoMinVolume: number;
  /** Мин. длительность серии, сек (0 — без порога) */
  algoMinDurationSec: number;
}

/**
 * Общие опции детекции TWAP из настроек тикера (без clipGapMs — его задают FromPrints/FromClips).
 */
export function buildMoexAlgoDetectionOptions(
  settings: MoexAlgoSettingsLike,
  nowMs: number,
): MoexAlgoDetectionOptions {
  return {
    minVolume: Math.max(0, Number.isFinite(settings.algoMinVolume) ? settings.algoMinVolume : 0),
    minDurationMs: Math.max(
      0,
      (Number.isFinite(settings.algoMinDurationSec) ? settings.algoMinDurationSec : 0) * 1000,
    ),
    nowMs,
  };
}

/**
 * Детекция TWAP по сырым принтам (реплей / батч): склейка клипов с дефолтным gap.
 */
export function detectMoexAlgosFromPrints(
  prints: readonly MoexAlgoTrade[],
  options: MoexAlgoDetectionOptions = {},
): MoexAlgoPattern[] {
  const { clipGapMs: _ignored, ...rest } = options;
  return detectMoexAlgoPatterns([...prints], {
    ...rest,
    clipGapMs: MOEX_ALGO_DEFAULT_CLIP_GAP_MS,
  });
}

/**
 * Детекция TWAP по уже склеенным клипам (live buffer с тем же gap, что FromPrints).
 * Повторная склейка отключена (clipGapMs: 0).
 */
export function detectMoexAlgosFromClips(
  clips: readonly MoexAlgoTrade[],
  options: MoexAlgoDetectionOptions = {},
): MoexAlgoPattern[] {
  const { clipGapMs: _ignored, ...rest } = options;
  return detectMoexAlgoPatterns([...clips], {
    ...rest,
    clipGapMs: 0,
  });
}

/**
 * Сливает сессионные и свежие паттерны (live поверх скользящего окна клипов).
 * При расширении диапазона наращивает count по новым слотам сетки — иначе ×N «залипает» на размере окна.
 */
export function mergeMoexAlgoSession(
  session: readonly MoexAlgoPattern[],
  fresh: readonly MoexAlgoPattern[],
): MoexAlgoPattern[] {
  if (session.length === 0) {
    return consolidateMoexAlgoPatterns(fresh).sort((a, b) => a.startTime - b.startTime);
  }
  if (fresh.length === 0) {
    return [...session].sort((a, b) => a.startTime - b.startTime);
  }

  const merged = consolidateMoexAlgoPatterns([...session, ...fresh]);
  const prevByKey = new Map<string, MoexAlgoPattern>();
  for (const pattern of session) {
    prevByKey.set(sessionAlgoKey(pattern), pattern);
  }

  const withGrownCount = merged.map((pattern) => {
    const prev = prevByKey.get(sessionAlgoKey(pattern));
    if (!prev || !(pattern.intervalMs > 0)) return pattern;

    let count = Math.max(prev.count, pattern.count);
    if (pattern.lastTime > prev.lastTime) {
      const added = Math.round((pattern.lastTime - prev.lastTime) / pattern.intervalMs);
      if (added > 0) count = Math.max(count, prev.count + added);
    }
    if (pattern.startTime < prev.startTime) {
      const added = Math.round((prev.startTime - pattern.startTime) / pattern.intervalMs);
      if (added > 0) count = Math.max(count, prev.count + added);
    }
    if (count === pattern.count) return pattern;
    return { ...pattern, count };
  });

  return withGrownCount.sort((a, b) => a.startTime - b.startTime);
}

/**
 * Ключ серии для session-merge (сторона + объём + период).
 */
function sessionAlgoKey(pattern: MoexAlgoPattern): string {
  return `${pattern.side}:${Math.round(pattern.volume)}:${Math.round(pattern.intervalMs)}`;
}

/**
 * Один ли объём/сторона (с допуском по объёму).
 */
function sameAlgoVolumeSide(
  left: MoexAlgoPattern,
  right: MoexAlgoPattern,
  volumeTolerance: number = MOEX_ALGO_DEFAULT_VOLUME_TOLERANCE,
): boolean {
  if (left.side !== right.side) return false;
  const lo = Math.min(left.volume, right.volume);
  const hi = Math.max(left.volume, right.volume);
  if (!(lo > 0)) return left.volume === right.volume;
  return hi / lo <= 1 + Math.max(0, volumeTolerance);
}

/**
 * Интервалы близки (отношение ≤ 1.15).
 */
function similarAlgoIntervalMs(leftMs: number, rightMs: number): boolean {
  const lo = Math.min(leftMs, rightMs);
  const hi = Math.max(leftMs, rightMs);
  if (!(lo > 0)) return true;
  return hi / lo <= 1.15;
}

/**
 * Редкий период — целочисленная гармоника более частого (2×…12×).
 * Типичный шум: 184с при живом TWAP 26с (≈7×).
 */
function isAlgoIntervalHarmonicOf(sparseMs: number, denseMs: number): boolean {
  if (!(sparseMs > denseMs) || !(denseMs > 0)) return false;
  const ratio = sparseMs / denseMs;
  for (let k = 2; k <= 12; k += 1) {
    if (Math.abs(ratio - k) / k <= 0.08) return true;
  }
  return false;
}

/**
 * Диапазоны пересекаются или стыкуются с зазором ≤ maxGapMs.
 */
function algoTimeRangesNear(
  left: MoexAlgoPattern,
  right: MoexAlgoPattern,
  maxGapMs: number,
): boolean {
  const gap = Math.max(0, Math.max(left.startTime, right.startTime) - Math.min(left.lastTime, right.lastTime));
  if (gap === 0) {
    // Пересечение или касание.
    return left.lastTime >= right.startTime && right.lastTime >= left.startTime;
  }
  return gap <= maxGapMs;
}

/**
 * Убирает гармоники и короткие обрезки той же сетки; оставляет один TWAP на объём/сторону/период.
 * Соседей с близким интервалом сливает в более плотный (расширяет start/last/count).
 */
export function consolidateMoexAlgoPatterns(patterns: readonly MoexAlgoPattern[]): MoexAlgoPattern[] {
  if (patterns.length <= 1) return [...patterns];

  const byDensity = [...patterns].sort((a, b) => {
    const aDensity = a.count / Math.max(1, a.intervalMs);
    const bDensity = b.count / Math.max(1, b.intervalMs);
    if (bDensity !== aDensity) return bDensity - aDensity;
    if (b.count !== a.count) return b.count - a.count;
    return a.startTime - b.startTime;
  });

  const kept: MoexAlgoPattern[] = [];
  for (const candidate of byDensity) {
    let absorbed = false;
    for (let i = 0; i < kept.length; i += 1) {
      const existing = kept[i];
      if (!sameAlgoVolumeSide(existing, candidate)) continue;

      // Гармоника более частого / плотного уже принятого — просто отбрасываем.
      if (
        isAlgoIntervalHarmonicOf(candidate.intervalMs, existing.intervalMs) &&
        algoTimeRangesNear(existing, candidate, existing.intervalMs * 5)
      ) {
        absorbed = true;
        break;
      }

      // Тот же период: сливаем в более плотный (existing уже в kept раньше).
      if (similarAlgoIntervalMs(existing.intervalMs, candidate.intervalMs)) {
        const maxGap = Math.max(existing.intervalMs, candidate.intervalMs) * 5;
        if (!algoTimeRangesNear(existing, candidate, maxGap)) continue;
        kept[i] = {
          ...existing,
          startTime: Math.min(existing.startTime, candidate.startTime),
          lastTime: Math.max(existing.lastTime, candidate.lastTime),
          count: Math.max(existing.count, candidate.count),
          active: existing.active || candidate.active,
        };
        absorbed = true;
        break;
      }
    }
    if (!absorbed) kept.push({ ...candidate });
  }

  return kept;
}

/**
 * Группирует клипы по стороне и объёму с относительным допуском.
 * Внутри стороны клипы сортируются по объёму, группа якорится на первом (меньшем) объёме:
 * клип попадает в группу, пока volume <= anchor * (1 + tolerance).
 * Каждая группа возвращается отсортированной по времени.
 */
function groupClipsByVolume(clips: readonly MoexAlgoTrade[], volumeTolerance: number): MoexAlgoTrade[][] {
  const bySide = new Map<MoexAlgoTrade['side'], MoexAlgoTrade[]>();
  for (const clip of clips) {
    const list = bySide.get(clip.side);
    if (list) {
      list.push(clip);
    } else {
      bySide.set(clip.side, [clip]);
    }
  }

  const groups: MoexAlgoTrade[][] = [];
  const tolerance = Math.max(0, volumeTolerance);
  for (const sideClips of bySide.values()) {
    const byVolume = [...sideClips].sort((a, b) => a.volume - b.volume);
    let current: MoexAlgoTrade[] = [];
    let anchorVolume = 0;
    for (const clip of byVolume) {
      if (current.length > 0 && clip.volume <= anchorVolume * (1 + tolerance)) {
        current.push(clip);
        continue;
      }
      if (current.length > 0) {
        groups.push(current.sort((a, b) => a.time - b.time));
      }
      current = [clip];
      anchorVolume = clip.volume;
    }
    if (current.length > 0) {
      groups.push(current.sort((a, b) => a.time - b.time));
    }
  }
  return groups;
}

interface ScoredAlgoPattern extends MoexAlgoPattern {
  /** Доля заполненных слотов */
  fillRate: number;
}

/**
 * Разрыв между клипами, после которого считаем разные эпизоды TWAP.
 * 2 мин: редкий алгос ~88с не режется, а дыра 17:00→18:40 (~100 мин) — да.
 */
const MOEX_ALGO_EPISODE_GAP_MS = 120_000;

/**
 * Ищет регулярные серии по времени среди клипов одного объёма/стороны.
 * Период сидится соседними клипами; матч — относительно последнего попавшего клипа
 * (не абсолютная сетка от якоря: иначе за десятки минут набегает фазовый дрейф
 * и ×N сильно занижается при живом ~1с TWAP).
 */

function extractActiveAlgoPatterns(
  trades: MoexAlgoTrade[],
  toleranceMs: number,
  minLength: number,
  debounceMultiplier: number,
  minIntervalMs: number,
  minFillRate: number,
  nowMs: number,
): MoexAlgoPattern[] {
  if (trades.length < minLength) {
    return [];
  }

  // Сначала режем по паузе ≥30с — иначе якорь днём матчит вечер на той же фазе 1.1с.
  const episodes = splitAlgoTradesByGap(trades, MOEX_ALGO_EPISODE_GAP_MS);
  const candidates: ScoredAlgoPattern[] = [];
  for (const episode of episodes) {
    candidates.push(
      ...collectAlgoPatternCandidates(
        episode,
        toleranceMs,
        minLength,
        debounceMultiplier,
        minIntervalMs,
        minFillRate,
        nowMs,
      ),
    );
  }

  if (candidates.length === 0) return [];

  candidates.sort((a, b) => {
    if (isBetterAlgoPattern(a, b)) return -1;
    if (isBetterAlgoPattern(b, a)) return 1;
    return 0;
  });

  /**
   * Оставляем несколько серий с близким периодом, если они разнесены по времени.
   * Близких по времени — сливаем (расширяем start/last), а не дропаем более короткий префикс:
   * иначе плотный кусок с 18:41 вытесняет ранний якорь с 18:40 и Gantt «прыгает» вперёд.
   */
  const kept: ScoredAlgoPattern[] = [];

  for (const candidate of candidates) {
    let merged = false;
    for (let i = 0; i < kept.length; i += 1) {
      const existing = kept[i]!;
      const lo = Math.min(existing.intervalMs, candidate.intervalMs);
      const hi = Math.max(existing.intervalMs, candidate.intervalMs);
      if (!(lo > 0) || hi / lo > 1.15) continue;
      const maxGap = Math.max(existing.intervalMs, candidate.intervalMs) * 5;
      if (!algoTimeRangesNear(existing, candidate, maxGap)) continue;
      kept[i] = {
        ...existing,
        startTime: Math.min(existing.startTime, candidate.startTime),
        lastTime: Math.max(existing.lastTime, candidate.lastTime),
        count: Math.max(existing.count, candidate.count),
        active: existing.active || candidate.active,
        fillRate: Math.max(existing.fillRate, candidate.fillRate),
      };
      merged = true;
      break;
    }
    if (!merged) kept.push(candidate);
  }

  return kept.map((candidate) => {
    const { fillRate: _fillRate, ...pattern } = candidate;
    return pattern;
  });
}

/**
 * Режет клипы на эпизоды по паузе > maxGapMs (день / вечер и т.п.).
 */
function splitAlgoTradesByGap(trades: readonly MoexAlgoTrade[], maxGapMs: number): MoexAlgoTrade[][] {
  if (!trades.length) return [];
  const episodes: MoexAlgoTrade[][] = [];
  let current: MoexAlgoTrade[] = [trades[0]!];
  for (let i = 1; i < trades.length; i += 1) {
    const trade = trades[i]!;
    if (trade.time - current[current.length - 1]!.time > maxGapMs) {
      episodes.push(current);
      current = [trade];
    } else {
      current.push(trade);
    }
  }
  episodes.push(current);
  return episodes;
}

/**
 * Кандидаты TWAP внутри одного эпизода.
 * Клип принимается, если отстоит от последнего matched на k·period ± tolerance (k≥1).
 */
function collectAlgoPatternCandidates(
  trades: readonly MoexAlgoTrade[],
  toleranceMs: number,
  minLength: number,
  debounceMultiplier: number,
  minIntervalMs: number,
  minFillRate: number,
  nowMs: number,
): ScoredAlgoPattern[] {
  if (trades.length < minLength) return [];

  const candidates: ScoredAlgoPattern[] = [];
  const n = trades.length;

  for (let i = 0; i < n - 1; i++) {
    const anchor = trades[i]!;
    const period = trades[i + 1]!.time - anchor.time;
    if (period < minIntervalMs) continue;

    const matched: MoexAlgoTrade[] = [anchor, trades[i + 1]!];
    let lastMatchedTime = trades[i + 1]!.time;

    for (let k = i + 2; k < n; k++) {
      const trade = trades[k]!;
      const dt = trade.time - lastMatchedTime;
      if (dt <= 0) continue;
      const slots = Math.round(dt / period);
      // slots < 1 — слишком рано (шум/джиттер); не на якоре.
      if (slots < 1) continue;
      if (Math.abs(dt - slots * period) > toleranceMs) continue;
      matched.push(trade);
      // Перепривязка фазы: следующий слот считается от этого клипа.
      lastMatchedTime = trade.time;
    }

    const filledSuffix = takeActiveFilledSuffix(matched, period, minLength, minFillRate);
    if (!filledSuffix) continue;

    // Суффикс — плотное ядро; наружу — редкий префикс той же цепочки.
    const maxExpandGapMs = Math.max(period * 15, 5_000);
    const series = expandMatchedAroundSuffix(matched, filledSuffix, maxExpandGapMs);
    const first = series[0]!;
    const last = series[series.length - 1]!;
    // Медиана соседних интервалов серии — не сид первой пары (там бывает выброс 1036 vs 1101).
    const intervalMs = resolveSeriesIntervalMs(series, period);
    const suffixSpanSlots = Math.max(
      filledSuffix.length,
      Math.round(
        (filledSuffix[filledSuffix.length - 1]!.time - filledSuffix[0]!.time) / intervalMs,
      ) + 1,
    );
    const fillRate = filledSuffix.length / suffixSpanSlots;

    const count = series.length;
    const aliveMult = resolveMoexAlgoDebounceMultiplier({ count }, debounceMultiplier);
    const aliveUntil = last.time + intervalMs * aliveMult;
    const isActive = nowMs <= aliveUntil;

    candidates.push({
      volume: resolveDominantVolume(series),
      side: last.side,
      intervalMs,
      count,
      startTime: first.time,
      lastTime: last.time,
      active: isActive,
      fillRate,
    });
  }

  return candidates;
}

/**
 * Медианный интервал соседних клипов серии (только «однослотовые» зазоры около seed).
 */
function resolveSeriesIntervalMs(series: readonly MoexAlgoTrade[], seedPeriodMs: number): number {
  const seed = seedPeriodMs > 0 ? seedPeriodMs : 0;
  if (series.length < 2 || !(seed > 0)) return Math.round(Math.max(0, seed));

  const singleSlotGaps: number[] = [];
  for (let i = 1; i < series.length; i += 1) {
    const gap = series[i]!.time - series[i - 1]!.time;
    if (!(gap > 0)) continue;
    // Однослотовый шаг (не дыра ×2+): иначе медиана уезжает на 2·period.
    if (gap > seed * 1.5) continue;
    if (gap < seed * 0.5) continue;
    singleSlotGaps.push(gap);
  }
  if (!singleSlotGaps.length) return Math.round(seed);
  singleSlotGaps.sort((a, b) => a - b);
  return Math.round(singleSlotGaps[Math.floor(singleSlotGaps.length / 2)]!);
}

/**
 * Самый частый объём клипа в серии (при равенстве — более поздний), чтобы карточка не мигала 2621/2622.
 */
function resolveDominantVolume(series: readonly MoexAlgoTrade[]): number {
  const counts = new Map<number, number>();
  let dominant = series[series.length - 1]?.volume ?? 0;
  let dominantCount = 0;
  for (const clip of series) {
    const next = (counts.get(clip.volume) ?? 0) + 1;
    counts.set(clip.volume, next);
    if (next >= dominantCount) {
      dominant = clip.volume;
      dominantCount = next;
    }
  }
  return dominant;
}

/**
 * Самый длинный суффикс серии с fillRate >= minFillRate (активный кусок без жёсткого maxSkip).
 */
function takeActiveFilledSuffix(matched: MoexAlgoTrade[], period: number, minLength: number, minFillRate: number): MoexAlgoTrade[] | null {
  if (matched.length < minLength) return null;
  const last = matched[matched.length - 1]!;

  for (let start = 0; start <= matched.length - minLength; start++) {
    const sliceLen = matched.length - start;
    const first = matched[start]!;
    const spanSlots = Math.max(sliceLen, Math.round((last.time - first.time) / period) + 1);
    if (sliceLen / spanSlots >= minFillRate) {
      return matched.slice(start);
    }
  }

  return null;
}

/**
 * Расширяет плотный суффикс влево/вправо по matched, пока разрыв между соседними клипами ≤ maxGapMs.
 */
function expandMatchedAroundSuffix(
  matched: readonly MoexAlgoTrade[],
  filledSuffix: readonly MoexAlgoTrade[],
  maxGapMs: number,
): MoexAlgoTrade[] {
  if (!matched.length || !filledSuffix.length) return [...filledSuffix];
  const suffixStart = filledSuffix[0]!.time;
  const suffixEnd = filledSuffix[filledSuffix.length - 1]!.time;
  let lo = -1;
  let hi = -1;
  for (let i = 0; i < matched.length; i += 1) {
    const t = matched[i]!.time;
    if (t >= suffixStart && lo < 0) lo = i;
    if (t <= suffixEnd) hi = i;
  }
  if (lo < 0 || hi < 0 || hi < lo) return [...filledSuffix];

  while (lo > 0) {
    if (matched[lo]!.time - matched[lo - 1]!.time > maxGapMs) break;
    lo -= 1;
  }
  while (hi < matched.length - 1) {
    if (matched[hi + 1]!.time - matched[hi]!.time > maxGapMs) break;
    hi += 1;
  }
  return matched.slice(lo, hi + 1);
}

/**
 * Предпочитаем живую серию, затем плотность клипов (count/interval), затем более частый период.
 */
function isBetterAlgoPattern(candidate: ScoredAlgoPattern, best: ScoredAlgoPattern | null): boolean {
  if (!best) return true;
  if (candidate.active !== best.active) return candidate.active;
  const candidateDensity = candidate.count / candidate.intervalMs;
  const bestDensity = best.count / best.intervalMs;
  if (candidateDensity > bestDensity * 1.05) return true;
  if (bestDensity > candidateDensity * 1.05) return false;
  if (candidate.intervalMs < best.intervalMs) return true;
  if (candidate.intervalMs > best.intervalMs) return false;
  if (candidate.count > best.count) return true;
  if (candidate.count < best.count) return false;
  return candidate.lastTime > best.lastTime;
}
