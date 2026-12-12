// @ts-nocheck
import {
  buildMoexAlgoDetectionOptions,
  createMoexAlgoClipBuffer,
  detectMoexAlgosFromClips,
  mergeMoexAlgoSession,
  MOEX_ALGO_DEFAULT_CLIP_GAP_MS,
  MOEX_ALGO_DETECTION_WINDOW_MS,
  pushMoexAlgoPrint,
  shouldKeepMoexAlgoPatternInList,
  snapshotMoexAlgoClips,
  type MoexAlgoClipBufferState,
  type MoexAlgoPattern,
  type MoexAlgoTrade,
} from '../ScalpingMoex/detection/moex-algo-detection';
import type { MoexDetectionTickerSettings } from '../ScalpingMoex/moex-detection-settings';

/** Режим детекции TWAP в реплее. */
export type ReplayTwapDetectionMode = 'history' | 'realtime';

const TWAP_MODE_STORAGE_KEY = 'replay-twap-detection-mode-v1';

/**
 * Читает режим TWAP из localStorage.
 */
export function loadReplayTwapDetectionMode(): ReplayTwapDetectionMode {
  try {
    const raw = localStorage.getItem(TWAP_MODE_STORAGE_KEY);
    if (raw === 'realtime' || raw === 'history') return raw;
  } catch {
    /* ignore */
  }
  return 'history';
}

/**
 * Сохраняет режим TWAP.
 */
export function saveReplayTwapDetectionMode(mode: ReplayTwapDetectionMode): void {
  try {
    localStorage.setItem(TWAP_MODE_STORAGE_KEY, mode);
  } catch {
    /* ignore */
  }
}

/** Состояние инкрементальной детекции TWAP «как live» по playhead. */
export interface ReplayAlgoRealtimeEngine {
  /** Сделки дня по возрастанию time */
  trades: MoexAlgoTrade[];
  /** Индекс следующей непрочитанной сделки */
  nextIdx: number;
  /** Последний обработанный playhead, ms */
  lastPlayheadMs: number;
  /** Буфер клипов (окно как в скальпинге) */
  buffer: MoexAlgoClipBufferState;
  /** Сессионные паттерны */
  session: MoexAlgoPattern[];
}

/**
 * Создаёт движок realtime-TWAP по уже собранным сделкам дня.
 */
export function createReplayAlgoRealtimeEngine(
  trades: readonly MoexAlgoTrade[],
): ReplayAlgoRealtimeEngine {
  return {
    trades: [...trades].sort((a, b) => a.time - b.time),
    nextIdx: 0,
    lastPlayheadMs: Number.NEGATIVE_INFINITY,
    buffer: createMoexAlgoClipBuffer(),
    session: [],
  };
}

/**
 * Сбрасывает буфер/сессию (seek назад или смена дня).
 */
export function resetReplayAlgoRealtimeEngine(engine: ReplayAlgoRealtimeEngine): void {
  engine.nextIdx = 0;
  engine.lastPlayheadMs = Number.NEGATIVE_INFINITY;
  engine.buffer = createMoexAlgoClipBuffer();
  engine.session = [];
}

/**
 * Прогоняет сделки до playhead и возвращает TWAP «как будто смотрели live».
 * Seek назад — полный пересчёт с начала дня.
 */
export function advanceReplayAlgoRealtime(
  engine: ReplayAlgoRealtimeEngine,
  playheadMs: number,
  settings: Pick<MoexDetectionTickerSettings, 'algoMinVolume' | 'algoMinDurationSec'>,
): MoexAlgoPattern[] {
  if (!(playheadMs > 0) || engine.trades.length === 0) {
    resetReplayAlgoRealtimeEngine(engine);
    return [];
  }

  if (playheadMs < engine.lastPlayheadMs) {
    resetReplayAlgoRealtimeEngine(engine);
  }

  while (engine.nextIdx < engine.trades.length) {
    const trade = engine.trades[engine.nextIdx]!;
    if (trade.time > playheadMs) break;
    pushMoexAlgoPrint(engine.buffer, trade, {
      gapMs: MOEX_ALGO_DEFAULT_CLIP_GAP_MS,
      windowMs: MOEX_ALGO_DETECTION_WINDOW_MS,
    });
    engine.nextIdx += 1;
  }

  engine.lastPlayheadMs = playheadMs;

  const opts = buildMoexAlgoDetectionOptions(settings, playheadMs);
  const fresh = detectMoexAlgosFromClips(snapshotMoexAlgoClips(engine.buffer), opts);
  engine.session = mergeMoexAlgoSession(engine.session, fresh).filter((pattern) =>
    shouldKeepMoexAlgoPatternInList(pattern, playheadMs),
  );
  return engine.session;
}
