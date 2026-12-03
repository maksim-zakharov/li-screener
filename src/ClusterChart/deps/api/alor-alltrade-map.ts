import { MarketSubscription } from 'alor-api/dist/market-subscription';
import type { AlorMoexAlltrade } from '@/ClusterChart/alor-moex-types';

/**
 * Alor alltrade id — int64. В JSON без кавычек `JSON.parse` теряет младшие биты
 * (> Number.MAX_SAFE_INTEGER) → дедуп ленты схлопывает сделки.
 * Кавычим только кадры, похожие на AllTrades (не ордера/котировки).
 */
const ALOR_ALLTRADE_ID_RE = /"id"\s*:\s*(\d{16,})/g;

/**
 * Кавычит небезопасные числовые `id` в сыром JSON AllTrades до parse.
 */
export function quoteAlorAlltradeIdsInJsonText(text: string): string {
  if (!text) return text;
  // Simple: existing/side/oi; Slim: px или q+s+t (не путать с orderbook Slim b/a).
  const looksLikeAlltrade =
    text.includes('"existing"') ||
    text.includes('"px"') ||
    (text.includes('"oi"') && (text.includes('"side"') || text.includes('"s"'))) ||
    (text.includes('"q"') && text.includes('"s"') && text.includes('"t"') && text.includes('"id"'));
  if (!looksLikeAlltrade) return text;
  return text.replace(ALOR_ALLTRADE_ID_RE, '"id":"$1"');
}

/**
 * Нормализует id сделки: строка или safe integer → string; битый number → undefined.
 */
export function normalizeAlorAlltradeId(id: unknown): string | undefined {
  if (typeof id === 'string') {
    const trimmed = id.trim();
    return trimmed !== '' ? trimmed : undefined;
  }
  if (typeof id === 'number' && Number.isFinite(id)) {
    if (!Number.isSafeInteger(id)) return undefined;
    return String(id);
  }
  return undefined;
}

/**
 * Достаёт полезную нагрузку сделки из raw / `{ data, guid }`.
 */
function unwrapAlorAlltradePayload(raw: unknown): Record<string, unknown> | null {
  if (raw == null || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.data != null && typeof obj.data === 'object' && !Array.isArray(obj.data)) {
    return obj.data as Record<string, unknown>;
  }
  return obj;
}

/**
 * Маппинг сделки Alor AllTrades (Simple / Slim / обёртка data+guid) → wire фронта.
 */
export function mapAlorAlltrade(raw: unknown, existing?: boolean): AlorMoexAlltrade | null {
  const trade = unwrapAlorAlltradePayload(raw);
  if (!trade) return null;

  const priceRaw = trade.price ?? trade.px;
  const qtyRaw = trade.qty ?? trade.q;
  const sideRaw = trade.side ?? trade.s;
  const timeRaw = trade.time;
  const tsRaw = trade.timestamp ?? trade.t;

  const price = typeof priceRaw === 'number' ? priceRaw : Number(priceRaw);
  const qty = typeof qtyRaw === 'number' ? qtyRaw : Number(qtyRaw);
  if (!(price > 0) || !Number.isFinite(qty)) return null;

  let timestamp: number;
  if (typeof tsRaw === 'number' && Number.isFinite(tsRaw) && tsRaw > 0) {
    // Slim/Simple иногда отдают unix sec — поднимаем до ms.
    timestamp = tsRaw < 1e12 ? tsRaw * 1000 : tsRaw;
  } else if (typeof timeRaw === 'string' && timeRaw) {
    const parsed = Date.parse(timeRaw);
    timestamp = Number.isFinite(parsed) ? parsed : Date.now();
  } else {
    timestamp = Date.now();
  }

  const side = String(sideRaw ?? '').toLowerCase() === 'sell' ? 'sell' : 'buy';
  const existingFlag =
    existing === true ||
    trade.existing === true ||
    trade.h === true;

  const id = normalizeAlorAlltradeId(trade.id);
  const oiRaw = trade.oi;
  const oi = typeof oiRaw === 'number' ? oiRaw : Number(oiRaw);
  const out: AlorMoexAlltrade = {
    price,
    qty,
    side,
    timestamp,
    existing: existingFlag,
  };
  if (id != null) out.id = id;
  if (Number.isFinite(oi) && oi > 0) {
    out.oi = oi;
  }
  return out;
}

/**
 * Парсит JSON-массив REST alltrades с сохранением bigint id строкой.
 */
export function parseAlorAlltradesJsonText(text: string, existing?: boolean): AlorMoexAlltrade[] {
  const safe = quoteAlorAlltradeIdsInJsonText(text);
  let parsed: unknown;
  try {
    parsed = JSON.parse(safe);
  } catch {
    return [];
  }
  const list = Array.isArray(parsed) ? parsed : [];
  const out: AlorMoexAlltrade[] = [];
  for (const item of list) {
    const mapped = mapAlorAlltrade(item, existing);
    if (mapped) out.push(mapped);
  }
  return out;
}

let marketSubscriptionIdPatchApplied = false;

/**
 * Патчит `MarketSubscription.handler` в alor-api: кавычит AllTrades id до JSON.parse.
 * Идемпотентно; без патча live-id остаются number и дедуп убивает ленту.
 */
export function ensureAlorMarketSubscriptionBigIntIdsPatched(): void {
  if (marketSubscriptionIdPatchApplied) return;
  marketSubscriptionIdPatchApplied = true;
  const proto = MarketSubscription?.prototype as
    | { handler: (this: unknown, event: string) => void }
    | undefined;
  if (!proto || typeof proto.handler !== 'function') {
    marketSubscriptionIdPatchApplied = false;
    return;
  }
  const original = proto.handler;
  proto.handler = function patchedAlorAlltradeIdHandler(this: unknown, event: string) {
    const safe = typeof event === 'string' ? quoteAlorAlltradeIdsInJsonText(event) : event;
    return original.call(this, safe);
  };
}
