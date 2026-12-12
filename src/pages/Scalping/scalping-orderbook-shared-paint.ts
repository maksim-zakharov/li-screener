// @ts-nocheck
/**
 * Общий paint-scheduler на вкладку: стаканы + канвас-графики + TV canvas-оверлеи.
 * Один RAF, dirty-виджеты по бюджету времени.
 * Галочка Perf: localStorage `scalping-orderbook-shared-paint=1`.
 */

/** Ключ localStorage. */
export const SCALPING_ORDERBOOK_SHARED_PAINT_STORAGE_KEY = 'scalping-orderbook-shared-paint';

/**
 * Бюджет main-thread на один кадр (мс).
 * После бюджета оставшиеся dirty переносятся на следующий RAF.
 */
export const SCALPING_ORDERBOOK_SHARED_PAINT_BUDGET_MS = 12;

/** Стабильный id виджета (обычно `{}` из useRef). */
export type ScalpingOrderbookSharedPaintId = object;

type PaintFn = () => void;

let enabledCache: boolean | null = null;
const enabledListeners = new Set<(enabled: boolean) => void>();

const dirtyOrder: ScalpingOrderbookSharedPaintId[] = [];
const dirtyPaints = new Map<ScalpingOrderbookSharedPaintId, PaintFn>();
let rafId = 0;

/**
 * Глобальный режим: один RAF на стаканы, канвас-графики и TV canvas-оверлеи.
 */
export function isScalpingOrderbookSharedPaintEnabled(): boolean {
  if (enabledCache != null) return enabledCache;
  try {
    if (typeof localStorage === 'undefined') {
      enabledCache = false;
      return false;
    }
    enabledCache = localStorage.getItem(SCALPING_ORDERBOOK_SHARED_PAINT_STORAGE_KEY) === '1';
    return enabledCache;
  } catch {
    enabledCache = false;
    return false;
  }
}

/**
 * Вкл/выкл общий paint-scheduler. Persist в localStorage.
 */
export function setScalpingOrderbookSharedPaintEnabled(enabled: boolean): void {
  enabledCache = enabled;
  try {
    if (typeof localStorage !== 'undefined') {
      if (enabled) {
        localStorage.setItem(SCALPING_ORDERBOOK_SHARED_PAINT_STORAGE_KEY, '1');
      } else {
        localStorage.removeItem(SCALPING_ORDERBOOK_SHARED_PAINT_STORAGE_KEY);
      }
    }
  } catch {
    // ignore
  }
  if (!enabled) {
    clearSharedPaintQueue();
  }
  for (const listener of enabledListeners) {
    listener(enabled);
  }
}

/**
 * Подписка на смену флага общего scheduler.
 */
export function subscribeScalpingOrderbookSharedPaint(
  listener: (enabled: boolean) => void,
): () => void {
  enabledListeners.add(listener);
  listener(isScalpingOrderbookSharedPaintEnabled());
  return () => {
    enabledListeners.delete(listener);
  };
}

/**
 * Сброс кэша флага (тесты).
 */
export function resetScalpingOrderbookSharedPaintCache(): void {
  enabledCache = null;
}

/**
 * Поставить виджет в dirty-очередь (один paint на id до flush).
 */
export function scheduleScalpingOrderbookSharedPaint(
  id: ScalpingOrderbookSharedPaintId,
  paint: PaintFn,
): void {
  if (!dirtyPaints.has(id)) {
    dirtyOrder.push(id);
  }
  dirtyPaints.set(id, paint);
  if (rafId) return;
  if (typeof requestAnimationFrame === 'undefined') {
    flushSharedPaintFrame();
    return;
  }
  rafId = requestAnimationFrame(() => {
    rafId = 0;
    flushSharedPaintFrame();
  });
}

/**
 * Если общий paint вкл. — в очередь; иначе снять id и вызвать paint сразу.
 * Для TV canvas-оверлеев / канвас-графиков с одной точкой входа.
 */
export function runOrScheduleScalpingOrderbookSharedPaint(
  id: ScalpingOrderbookSharedPaintId,
  paint: PaintFn,
): void {
  if (isScalpingOrderbookSharedPaintEnabled()) {
    scheduleScalpingOrderbookSharedPaint(id, paint);
    return;
  }
  cancelScalpingOrderbookSharedPaint(id);
  paint();
}

/**
 * Снять виджет с очереди (unmount / переключение режима).
 */
export function cancelScalpingOrderbookSharedPaint(id: ScalpingOrderbookSharedPaintId): void {
  if (!dirtyPaints.delete(id)) return;
  const idx = dirtyOrder.indexOf(id);
  if (idx >= 0) dirtyOrder.splice(idx, 1);
}

/**
 * Число dirty-виджетов (тесты / отладка).
 */
export function getScalpingOrderbookSharedPaintDirtyCount(): number {
  return dirtyPaints.size;
}

/**
 * Полный сброс очереди и RAF (тесты / выключение флага).
 */
export function clearScalpingOrderbookSharedPaintQueue(): void {
  clearSharedPaintQueue();
}

function clearSharedPaintQueue(): void {
  dirtyOrder.length = 0;
  dirtyPaints.clear();
  if (rafId && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(rafId);
  }
  rafId = 0;
}

/**
 * Один кадр: paint dirty по порядку, пока есть бюджет.
 */
function flushSharedPaintFrame(): void {
  const budgetMs = SCALPING_ORDERBOOK_SHARED_PAINT_BUDGET_MS;
  const startedAt = performance.now();
  let painted = 0;

  while (dirtyOrder.length > 0) {
    if (painted > 0 && performance.now() - startedAt >= budgetMs) {
      break;
    }
    const id = dirtyOrder.shift();
    if (!id) break;
    const paint = dirtyPaints.get(id);
    dirtyPaints.delete(id);
    if (!paint) continue;
    paint();
    painted += 1;
  }

  if (dirtyOrder.length === 0) return;
  if (typeof requestAnimationFrame === 'undefined') {
    flushSharedPaintFrame();
    return;
  }
  if (rafId) return;
  rafId = requestAnimationFrame(() => {
    rafId = 0;
    flushSharedPaintFrame();
  });
}
