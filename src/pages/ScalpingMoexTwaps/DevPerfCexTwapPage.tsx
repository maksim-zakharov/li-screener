// @ts-nocheck
import React, { Profiler, useEffect, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { ScalpingAsterTwapsPage } from './ScalpingAsterTwapsPage';
import { ScalpingBinanceTwapsPage } from './ScalpingBinanceTwapsPage';
import { asterTwapSymbolListStore, binanceTwapSymbolListStore } from './cex-twap-symbol-list.store';

/** Метрики DEV-прогона для Puppeteer / console. */
export interface TwapPerfSnapshot {
  /** Venue страницы. */
  venue: 'aster' | 'binance';
  /** Секунд с монтирования. */
  elapsedSec: number;
  /** Число commit-рендеров Profiler (всё поддерево страницы). */
  renders: number;
  /** Сумма actualDuration, ms. */
  renderDurationMs: number;
  /** Макс. actualDuration одного commit, ms. */
  maxRenderMs: number;
  /** Число long tasks (>50ms). */
  longTaskCount: number;
  /** Суммарная длительность long tasks, ms. */
  longTaskTotalMs: number;
  /** Макс. long task, ms. */
  longTaskMaxMs: number;
  /** Число уведомлений list-стора. */
  listStoreNotifies: number;
  /** Текущее число строк списка. */
  listRows: number;
  /** JS heap used, MB (Chrome). */
  heapUsedMb: number | null;
  /** JS heap total, MB. */
  heapTotalMb: number | null;
}

declare global {
  interface Window {
    /** Снимок метрик DEV-страницы. */
    __TWAP_PERF__?: TwapPerfSnapshot;
  }
}

/**
 * DEV-only: реальные Aster/Binance TWAP-страницы без auth-gate + Profiler/longtask метрики.
 * Статус-бар обновляется через DOM, без setState — иначе сам замер раздувает ререндеры.
 * URL: /dev/perf-cex-twap/binance | /dev/perf-cex-twap/aster
 */
export function DevPerfCexTwapPage() {
  const { venue: venueParam } = useParams<{ venue?: string }>();
  const venue = venueParam === 'aster' ? 'aster' : 'binance';
  const barRef = useRef<HTMLDivElement>(null);
  const startedAtRef = useRef(performance.now());
  const rendersRef = useRef(0);
  const renderDurationRef = useRef(0);
  const maxRenderRef = useRef(0);
  const longTasksRef = useRef<number[]>([]);
  const listNotifiesRef = useRef(0);
  const listStore = venue === 'aster' ? asterTwapSymbolListStore : binanceTwapSymbolListStore;

  useEffect(() => {
    startedAtRef.current = performance.now();
    rendersRef.current = 0;
    renderDurationRef.current = 0;
    maxRenderRef.current = 0;
    longTasksRef.current = [];
    listNotifiesRef.current = 0;

    const unsub = listStore.subscribe(() => {
      listNotifiesRef.current += 1;
    });

    let observer: PerformanceObserver | null = null;
    try {
      observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          longTasksRef.current.push(entry.duration);
        }
      });
      observer.observe({ type: 'longtask', buffered: true } as PerformanceObserverInit);
    } catch {
      // longtask может быть недоступен
    }

    const publish = () => {
      const memory = (performance as Performance & { memory?: { usedJSHeapSize: number; totalJSHeapSize: number } })
        .memory;
      const longTasks = longTasksRef.current;
      const snapshot: TwapPerfSnapshot = {
        venue,
        elapsedSec: Math.round((performance.now() - startedAtRef.current) / 1000),
        renders: rendersRef.current,
        renderDurationMs: Math.round(renderDurationRef.current),
        maxRenderMs: Math.round(maxRenderRef.current),
        longTaskCount: longTasks.length,
        longTaskTotalMs: Math.round(longTasks.reduce((sum, value) => sum + value, 0)),
        longTaskMaxMs: Math.round(longTasks.reduce((max, value) => Math.max(max, value), 0)),
        listStoreNotifies: listNotifiesRef.current,
        listRows: listStore.getSnapshot().length,
        heapUsedMb: memory ? Math.round((memory.usedJSHeapSize / 1048576) * 10) / 10 : null,
        heapTotalMb: memory ? Math.round((memory.totalJSHeapSize / 1048576) * 10) / 10 : null,
      };
      window.__TWAP_PERF__ = snapshot;
      if (barRef.current) {
        barRef.current.textContent =
          `DEV perf ${snapshot.venue} · renders=${snapshot.renders} · max=${snapshot.maxRenderMs}ms · ` +
          `longtasks=${snapshot.longTaskCount}/${snapshot.longTaskMaxMs}ms · rows=${snapshot.listRows} · ` +
          `heap=${snapshot.heapUsedMb ?? 'n/a'}MB · listNotify=${snapshot.listStoreNotifies} · t=${snapshot.elapsedSec}s`;
      }
    };

    publish();
    const id = window.setInterval(publish, 1000);
    return () => {
      unsub();
      observer?.disconnect();
      window.clearInterval(id);
    };
  }, [listStore, venue]);

  const onRender: React.ProfilerOnRenderCallback = (_id, _phase, actualDuration) => {
    rendersRef.current += 1;
    renderDurationRef.current += actualDuration;
    if (actualDuration > maxRenderRef.current) {
      maxRenderRef.current = actualDuration;
    }
  };

  return (
    <div className="flex h-screen min-h-0 flex-col">
      <div
        ref={barRef}
        className="shrink-0 border-b border-border bg-card px-3 py-1 font-mono text-[11px] text-muted-foreground"
      />
      <div className="min-h-0 flex-1 overflow-hidden">
        <Profiler id={`cex-twap-${venue}`} onRender={onRender}>
          {venue === 'aster' ? <ScalpingAsterTwapsPage /> : <ScalpingBinanceTwapsPage />}
        </Profiler>
      </div>
    </div>
  );
}
