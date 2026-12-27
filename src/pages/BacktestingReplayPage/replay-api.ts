// @ts-nocheck
import { ensureReplayApiBaseUrl, getReplayApiBaseUrl } from '../../config/replay-backend-origin';

export { ensureReplayApiBaseUrl } from '../../config/replay-backend-origin';

/** Метаданные символа в ClickHouse. */
export interface ReplaySymbolInfo {
  /** Тикер */
  symbol: string;
  /** Минимальное event_time */
  minTime: string;
  /** Максимальное event_time */
  maxTime: string;
  /** Число сделок */
  tradeCount: number;
  /** Число снимков стакана */
  orderbookCount: number;
}

/** День с данными. */
export interface ReplayDayAvailability {
  /** YYYY-MM-DD */
  day: string;
  /** Начало */
  minTime: string;
  /** Конец */
  maxTime: string;
  /** Сделки */
  tradeCount: number;
  /** Стаканы */
  orderbookCount: number;
}

/** Уровень стакана из CH. */
export interface ReplayBookLevel {
  /** Цена */
  price: number;
  /** Объём (volume в Alor) */
  volume?: number;
  /** Объём (qty) */
  qty?: number;
}

/** Payload сделки. */
export interface ReplayTradePayload {
  /** ID */
  tradeId: number;
  /** Цена */
  price: number;
  /** Объём */
  qty: number;
  /** Сторона */
  side: string;
  /** Board */
  board: string;
}

/** Payload стакана. */
export interface ReplayOrderbookPayload {
  /** Глубина */
  depth: number;
  /** Bids */
  bids: ReplayBookLevel[] | unknown;
  /** Asks */
  asks: ReplayBookLevel[] | unknown;
}

/** Событие timeline. */
export interface ReplayTimelineEvent {
  /** Время ISO */
  t: string;
  /** Тип */
  kind: 'trade' | 'orderbook';
  /** Тикер */
  symbol: string;
  /** Сделка */
  trade?: ReplayTradePayload;
  /** Стакан */
  orderbook?: ReplayOrderbookPayload;
}

/** Ответ /replay/events. */
export interface ReplayEventsResponse {
  /** События */
  events: ReplayTimelineEvent[];
  /** Есть ещё */
  hasMore: boolean;
  /** Курсор */
  nextCursor?: string;
  /** Ближайший стакан ≤ from */
  initialOrderbook?: ReplayTimelineEvent | null;
}

/**
 * Синхронный origin: явный base или уже поднятый локальный API.
 * Нельзя брать `tauri.localhost` — WebView отдаёт index.html вместо JSON.
 */
export function resolveReplayApiOrigin(apiBaseUrl?: string): string {
  const explicit = (apiBaseUrl ?? getReplayApiBaseUrl()).trim().replace(/\/$/, '');
  if (explicit) return explicit;
  return '';
}

/**
 * Origin локального replay API: ждёт Tauri `get_replay_api_base`, если кэш ещё пуст.
 */
export async function resolveReplayApiOriginAsync(apiBaseUrl?: string): Promise<string> {
  const explicit = (apiBaseUrl ?? '').trim().replace(/\/$/, '');
  if (explicit) return explicit;
  const cached = getReplayApiBaseUrl().trim().replace(/\/$/, '');
  if (cached) return cached;
  return (await ensureReplayApiBaseUrl()).replace(/\/$/, '');
}

async function replayFetch<T>(
  path: string,
  params?: Record<string, string>,
  signal?: AbortSignal,
  apiBaseUrl?: string,
): Promise<T> {
  const base = await resolveReplayApiOriginAsync(apiBaseUrl);
  if (!base) {
    throw new Error('Replay API ещё не запущен');
  }
  const normalizedPath = path.replace(/^\//, '');
  const url = new URL(normalizedPath, `${base}/`);
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value) url.searchParams.set(key, value);
    }
  }
  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Replay API ${response.status}: ${text || response.statusText}`);
  }
  return (await response.json()) as T;
}

/**
 * Глобальный календарь дней с данными (без symbol).
 */
export async function fetchReplayDays(options?: {
  /** Abort */
  signal?: AbortSignal;
}): Promise<ReplayDayAvailability[]> {
  const data = await replayFetch<{ days: ReplayDayAvailability[] }>(
    'replay/days',
    undefined,
    options?.signal,
  );
  return data.days ?? [];
}

/**
 * Список символов с данными.
 * counts=false (по умолчанию) — только тикеры, без count/min/max.
 * day — YYYY-MM-DD: тикеры только за этот день (полный список).
 */
export async function fetchReplaySymbols(options?: {
  /** Включить tradeCount/orderbookCount (медленнее) */
  counts?: boolean;
  /** День YYYY-MM-DD */
  day?: string;
  /** Abort */
  signal?: AbortSignal;
}): Promise<ReplaySymbolInfo[]> {
  const counts = options?.counts === true;
  const day = options?.day?.trim() ?? '';
  const data = await replayFetch<{ symbols: ReplaySymbolInfo[] }>(
    'replay/symbols',
    {
      counts: counts ? '1' : '0',
      ...(day ? { day } : {}),
    },
    options?.signal,
  );
  return data.symbols ?? [];
}

/**
 * Случайный день с сделками и стаканом.
 * Предпочитает день ≠ excludeDay, если есть альтернативы.
 */
export function pickRandomReplayDayWithTradesAndOrderbook(
  days: readonly ReplayDayAvailability[],
  opts?: {
    /** Не выбирать этот день, если есть другие */
    excludeDay?: string;
    /** RNG 0..1 */
    random?: () => number;
  },
): string | null {
  const withBoth = days.filter((item) => item.tradeCount > 0 && item.orderbookCount > 0);
  if (withBoth.length === 0) return null;
  const exclude = opts?.excludeDay?.trim() ?? '';
  const pool =
    exclude && withBoth.length > 1
      ? withBoth.filter((item) => item.day !== exclude)
      : withBoth;
  const list = pool.length > 0 ? pool : withBoth;
  const rnd = opts?.random ?? Math.random;
  const idx = Math.floor(rnd() * list.length);
  return list[idx]?.day ?? null;
}

/**
 * Дни с данными по символу.
 * counts=false (по умолчанию) — day/min/max без count.
 */
export async function fetchReplayAvailability(
  symbol: string,
  options?: {
    /** Включить счётчики по дням */
    counts?: boolean;
    /** Abort */
    signal?: AbortSignal;
  },
): Promise<ReplayDayAvailability[]> {
  const counts = options?.counts === true;
  const data = await replayFetch<{ days: ReplayDayAvailability[] }>(
    'replay/availability',
    { symbol, counts: counts ? '1' : '0' },
    options?.signal,
  );
  return data.days ?? [];
}

/**
 * Счётчики и min/max за один день (после выбора даты).
 */
export async function fetchReplayDayStats(
  symbol: string,
  day: string,
  signal?: AbortSignal,
): Promise<ReplayDayAvailability> {
  const data = await replayFetch<{ day: ReplayDayAvailability }>(
    'replay/day-stats',
    { symbol, day },
    signal,
  );
  return data.day;
}

/** Детекция из ClickHouse (`alor.detections`) для реплея без пересчёта стакана. */
export interface ReplayStoredDetection {
  /** ISO появления */
  appearedAt: string;
  /** ISO снятия; нет = открытый эпизод */
  finishedAt?: string | null;
  /** Тикер */
  symbol: string;
  /** ice | squeeze | … */
  kind: string;
  /** bid|ask */
  side: string;
  /** Цена */
  price: number;
  /** Объём на появлении */
  volume: number;
  /** Порог */
  minVolume: number;
  /** manual|agent|offline|live */
  source: string;
  /** Произвольный meta */
  meta?: string;
}

/**
 * Детекции за день (или [from, to)) из ClickHouse.
 */
export async function fetchReplayDetections(params: {
  /** Тикер */
  symbol: string;
  /** UTC YYYY-MM-DD (взаимоисключает from/to) */
  day?: string;
  /** From ISO / ms */
  from?: string;
  /** To ISO / ms */
  to?: string;
  /** Фильтр kind (ice, …) */
  kind?: string;
  /** Abort */
  signal?: AbortSignal;
}): Promise<ReplayStoredDetection[]> {
  const data = await replayFetch<{ detections: ReplayStoredDetection[] }>(
    'replay/detections',
    {
      symbol: params.symbol,
      ...(params.day ? { day: params.day } : {}),
      ...(params.from ? { from: params.from } : {}),
      ...(params.to ? { to: params.to } : {}),
      ...(params.kind ? { kind: params.kind } : {}),
    },
    params.signal,
  );
  return Array.isArray(data.detections) ? data.detections : [];
}

/** Результат POST /replay/detections/backfill. */
export interface ReplayDetectionsBackfillResult {
  /** Тикер */
  symbol: string;
  /** День */
  day: string;
  /** Число сделок */
  tradeCount: number;
  /** Снимков стакана (thin) */
  orderbookCount: number;
  /** ice */
  iceCount: number;
  /** TWAP */
  algoCount: number;
  /** Крупные */
  largeTradeCount: number;
  /** kinds */
  kinds: string[];
}

/**
 * Пересчёт детекций за день на сервере (тот же алгоритм, что live TWAP/ice) → CH.
 */
export async function postReplayDetectionsBackfill(params: {
  /** Тикер */
  symbol: string;
  /** UTC YYYY-MM-DD */
  day: string;
  /** kinds через запятую; пусто = все */
  kinds?: string;
  /** Abort */
  signal?: AbortSignal;
}): Promise<ReplayDetectionsBackfillResult> {
  const base = await resolveReplayApiOriginAsync();
  const url = new URL('replay/detections/backfill', `${base}/`);
  url.searchParams.set('symbol', params.symbol);
  url.searchParams.set('day', params.day);
  if (params.kinds) url.searchParams.set('kinds', params.kinds);
  const response = await fetch(url.toString(), {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    signal: params.signal,
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Replay backfill ${response.status}: ${text || response.statusText}`);
  }
  return (await response.json()) as ReplayDetectionsBackfillResult;
}

/**
 * Окно до playhead для догрузки свежего стакана при seek (мс).
 * ASC LIMIT берёт начало окна — держим коротким, чтобы last OB был ≤ 60с от playhead.
 */
export const REPLAY_ORDERBOOK_SEEK_LOOKBACK_MS = 45_000;

/**
 * Лимит снимков стакана при seek-догрузке.
 */
export const REPLAY_ORDERBOOK_SEEK_LIMIT = 400;

/**
 * Чанк событий за интервал.
 */
export async function fetchReplayEvents(params: {
  /** Тикер */
  symbol: string;
  /** From ISO */
  from: string;
  /** To ISO */
  to: string;
  /** YYYY-MM-DD выбранного дня (для qscalp / pad −60с) */
  day?: string;
  /** Cursor */
  cursor?: string;
  /** Limit */
  limit?: number;
  /** asc — с начала, desc — с конца дня */
  direction?: 'asc' | 'desc';
  /** Поток: all | trades | orderbooks */
  stream?: ReplayEventStream;
  /** Abort */
  signal?: AbortSignal;
  /** Absolute API origin (для Worker) */
  apiBaseUrl?: string;
}): Promise<ReplayEventsResponse> {
  return replayFetch<ReplayEventsResponse>(
    'replay/events',
    {
      symbol: params.symbol,
      from: params.from,
      to: params.to,
      ...(params.day ? { day: params.day } : {}),
      ...(params.cursor ? { cursor: params.cursor } : {}),
      ...(params.limit ? { limit: String(params.limit) } : {}),
      ...(params.direction ? { direction: params.direction } : {}),
      ...(params.stream && params.stream !== 'all' ? { stream: params.stream } : {}),
    },
    params.signal,
    params.apiBaseUrl,
  );
}

/**
 * Стаканы за последние ~45с до playhead + nearest seed (если в окне пусто).
 * @deprecated предпочтительно {@link fetchReplayOrderbookWindow} (YouTube-буфер).
 */
export async function fetchReplayOrderbookAroundPlayhead(params: {
  /** Тикер */
  symbol: string;
  /** Playhead ms */
  playheadMs: number;
  /** Abort */
  signal?: AbortSignal;
}): Promise<ReplayEventsResponse> {
  const toMs = params.playheadMs + 1;
  const fromMs = Math.max(0, params.playheadMs - REPLAY_ORDERBOOK_SEEK_LOOKBACK_MS);
  return fetchReplayEvents({
    symbol: params.symbol,
    from: new Date(fromMs).toISOString(),
    to: new Date(toMs).toISOString(),
    stream: 'orderbooks',
    direction: 'asc',
    limit: REPLAY_ORDERBOOK_SEEK_LIMIT,
    signal: params.signal,
  });
}

/**
 * Окно стаканов [fromMs, toMs) — буфер как у YouTube (lookback + ahead от playhead).
 * Пагинирует до исчерпания hasMore в окне.
 * @deprecated для seek/prefetch — {@link fetchReplayOrderbookFrames} (paging=frames).
 */
export async function fetchReplayOrderbookWindow(params: {
  /** Тикер */
  symbol: string;
  /** From ms */
  fromMs: number;
  /** To ms */
  toMs: number;
  /** Abort */
  signal?: AbortSignal;
  /** Лимит страницы */
  pageLimit?: number;
}): Promise<ReplayEventsResponse> {
  if (!(params.toMs > params.fromMs)) {
    return { events: [], hasMore: false };
  }
  const events: ReplayTimelineEvent[] = [];
  let initialOrderbook: ReplayTimelineEvent | null | undefined;
  await fetchReplayEventsPages({
    symbol: params.symbol,
    from: new Date(params.fromMs).toISOString(),
    to: new Date(params.toMs).toISOString(),
    stream: 'orderbooks',
    direction: 'asc',
    signal: params.signal,
    pageLimit: params.pageLimit,
    onPage: (page) => {
      if (page.pageIndex === 1) {
        initialOrderbook = page.initialOrderbook;
      }
      if (page.events.length > 0) {
        events.push(...page.events);
      }
    },
  });
  return { events, hasMore: false, initialOrderbook };
}

/** Кадров стакана до playhead (paging=frames). ~8–10с при sample 20ms. */
export const REPLAY_ORDERBOOK_FRAMES_BEFORE = 500;

/** Кадров стакана после playhead / prefetch. ~30–40с при sample 20ms. */
export const REPLAY_ORDERBOOK_FRAMES_AFTER = 2_000;

/**
 * Стаканы по числу кадров вокруг at (бэкенд paging=frames).
 * Память ответа ≈ (before+after) × JSON, не зависит от плотности дня.
 */
export async function fetchReplayOrderbookFrames(params: {
  /** Тикер */
  symbol: string;
  /** Якорь (playhead / cursor), ms */
  atMs: number;
  /** YYYY-MM-DD выбранного дня */
  day?: string;
  /** Кадров ≤ at */
  before?: number;
  /** Кадров > at */
  after?: number;
  /** Abort */
  signal?: AbortSignal;
}): Promise<ReplayEventsResponse> {
  if (!(params.atMs > 0)) {
    return { events: [], hasMore: false };
  }
  const before = Math.max(0, params.before ?? REPLAY_ORDERBOOK_FRAMES_BEFORE);
  const after = Math.max(0, params.after ?? REPLAY_ORDERBOOK_FRAMES_AFTER);
  return replayFetch<ReplayEventsResponse>(
    'replay/events',
    {
      symbol: params.symbol,
      stream: 'orderbooks',
      paging: 'frames',
      at: new Date(params.atMs).toISOString(),
      before: String(before),
      after: String(after),
      ...(params.day ? { day: params.day } : {}),
    },
    params.signal,
  );
}

/** Первая страница сделок — меньше, чтобы быстрее стартовать реплей. */
export const REPLAY_EVENTS_FIRST_PAGE_LIMIT = 1_500;

/** Размер последующих страниц сделок при догрузке дня. */
export const REPLAY_EVENTS_PAGE_LIMIT = 9_000;

/**
 * Первая страница стаканов (JSON тяжёлый — маленький чанк).
 * Иначе прокси/браузер обрывают день около полудня при ~700k снимков.
 */
export const REPLAY_ORDERBOOK_FIRST_PAGE_LIMIT = 400;

/** Последующие страницы стаканов. */
export const REPLAY_ORDERBOOK_PAGE_LIMIT = 800;

/** Поток /replay/events. */
export type ReplayEventStream = 'all' | 'trades' | 'orderbooks';

/** Одна страница пагинации /replay/events. */
export interface ReplayEventsPage {
  /** События чанка */
  events: ReplayTimelineEvent[];
  /** Seed-стакан (только первая страница) */
  initialOrderbook?: ReplayTimelineEvent | null;
  /** Есть ещё страницы */
  hasMore: boolean;
  /** Курсор следующей страницы */
  nextCursor?: string;
  /** Номер страницы с 1 */
  pageIndex: number;
}

/**
 * Лимит страницы: первая меньше (TTI), дальше — полный размер.
 * Для orderbooks — отдельные (меньшие) лимиты из‑за размера JSON.
 */
export function resolveReplayEventsPageLimit(
  pageIndex: number,
  stream: ReplayEventStream = 'all',
): number {
  if (stream === 'orderbooks') {
    return pageIndex <= 1 ? REPLAY_ORDERBOOK_FIRST_PAGE_LIMIT : REPLAY_ORDERBOOK_PAGE_LIMIT;
  }
  return pageIndex <= 1 ? REPLAY_EVENTS_FIRST_PAGE_LIMIT : REPLAY_EVENTS_PAGE_LIMIT;
}

/**
 * Постраничная загрузка событий (для progressive replay).
 * onPage вызывается на каждую страницу; abort прерывает цикл.
 * Грузит все страницы до исчерпания hasMore (без лимита объёма / числа страниц).
 */
export async function fetchReplayEventsPages(params: {
  /** Тикер */
  symbol: string;
  /** From ISO */
  from: string;
  /** To ISO */
  to: string;
  /** YYYY-MM-DD выбранного дня */
  day?: string;
  /** Abort */
  signal?: AbortSignal;
  /** asc — с начала (по умолчанию), desc — с конца дня */
  direction?: 'asc' | 'desc';
  /** Поток событий */
  stream?: ReplayEventStream;
  /** Absolute API origin (для Worker) */
  apiBaseUrl?: string;
  /** Переопределение limit страницы (все страницы одинаковые) */
  pageLimit?: number;
  /** Колбэк страницы */
  onPage: (page: ReplayEventsPage) => void | Promise<void>;
}): Promise<void> {
  let cursor: string | undefined;
  let pages = 0;
  const direction = params.direction === 'desc' ? 'desc' : 'asc';
  const stream = params.stream ?? 'all';

  for (;;) {
    if (params.signal?.aborted) {
      throw new DOMException('AbortError', 'AbortError');
    }
    pages += 1;
    if (params.signal?.aborted) {
      throw new DOMException('AbortError', 'AbortError');
    }
    const chunk = await fetchReplayEvents({
      symbol: params.symbol,
      from: params.from,
      to: params.to,
      day: params.day,
      cursor,
      limit: params.pageLimit ?? resolveReplayEventsPageLimit(pages, stream),
      direction,
      stream,
      signal: params.signal,
      apiBaseUrl: params.apiBaseUrl,
    });
    const batch = chunk.events ?? [];
    const canContinue = Boolean(chunk.hasMore && chunk.nextCursor);
    await params.onPage({
      events: batch,
      initialOrderbook: pages === 1 ? chunk.initialOrderbook : undefined,
      hasMore: canContinue,
      nextCursor: chunk.nextCursor,
      pageIndex: pages,
    });
    // Пустой батч при hasMore+cursor — дыра/filter: двигаем курсор, не обрываем день.
    if (!canContinue) {
      break;
    }
    if (cursor && chunk.nextCursor === cursor) {
      break;
    }
    cursor = chunk.nextCursor;
  }
}

/**
 * Сливает два ASC-таймлайна (стакан перед сделкой при равном t).
 */
export function mergeReplayTimelineAsc(
  left: readonly ReplayTimelineEvent[],
  right: readonly ReplayTimelineEvent[],
): ReplayTimelineEvent[] {
  const out: ReplayTimelineEvent[] = [];
  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    const leftMs = Date.parse(left[i].t);
    const rightMs = Date.parse(right[j].t);
    if (leftMs < rightMs) {
      out.push(left[i]);
      i += 1;
      continue;
    }
    if (rightMs < leftMs) {
      out.push(right[j]);
      j += 1;
      continue;
    }
    const leftOb = left[i].kind === 'orderbook' || Boolean(left[i].orderbook);
    const rightOb = right[j].kind === 'orderbook' || Boolean(right[j].orderbook);
    if (leftOb && !rightOb) {
      out.push(left[i]);
      i += 1;
    } else if (rightOb && !leftOb) {
      out.push(right[j]);
      j += 1;
    } else {
      out.push(left[i]);
      i += 1;
    }
  }
  while (i < left.length) {
    out.push(left[i]);
    i += 1;
  }
  while (j < right.length) {
    out.push(right[j]);
    j += 1;
  }
  return out;
}

/**
 * Все события за интервал (пагинация по nextCursor).
 * initialOrderbook берётся только из первого чанка.
 */
export async function fetchAllReplayEvents(params: {
  /** Тикер */
  symbol: string;
  /** From ISO */
  from: string;
  /** To ISO */
  to: string;
  /** Abort при смене дня/символа */
  signal?: AbortSignal;
}): Promise<ReplayEventsResponse> {
  const events: ReplayTimelineEvent[] = [];
  let initialOrderbook: ReplayTimelineEvent | null | undefined;
  await fetchReplayEventsPages({
    ...params,
    onPage: (page) => {
      if (page.pageIndex === 1) {
        initialOrderbook = page.initialOrderbook;
      }
      if (page.events.length > 0) {
        events.push(...page.events);
      }
    },
  });
  return {
    events,
    hasMore: false,
    initialOrderbook,
  };
}
