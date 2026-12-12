// @ts-nocheck
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import type { ReplayCoverageSegment } from './replay-coverage';
import {
  buildReplayTimelineMarkHits,
  hitReplayTimelineMark,
  hitReplayTimelineZone,
  paintReplayTimelineCanvas,
  resolveReplayTimelineCanvasLayout,
  type ReplayTimelineCanvasLayout,
} from './replay-timeline-canvas';
import {
  followReplayTimelinePlayhead,
  panReplayTimelineView,
  replayTimelineZoomFactorFromWheel,
  zoomReplayTimelineView,
} from './replay-timeline-view';

/** Параметры покрытия/догрузки для imperative API. */
export interface ReplayTimelineCoverageUpdate {
  /** Покрытие сделок */
  tradesCoverage?: readonly ReplayCoverageSegment[];
  /** Покрытие стаканов */
  orderbooksCoverage?: readonly ReplayCoverageSegment[];
  /**
   * Union-покрытие (если stream-specific не заданы — копируется в оба).
   * Оставляем для простых сбросов.
   */
  coverage?: readonly ReplayCoverageSegment[];
  /** Левая граница загруженных сделок; null = догрузка сделок завершена */
  tradesLoadingFromMs?: number | null;
  /** Правая граница загруженных сделок */
  tradesLoadingToMs?: number | null;
  /** Левая граница зоны штриховки стакана; null = нет активной догрузки */
  orderbooksLoadingFromMs?: number | null;
  /** Правая граница зоны штриховки стакана */
  orderbooksLoadingToMs?: number | null;
  /** remainder | window — см. paintReplayTimelineCanvas */
  orderbooksLoadingStyle?: 'remainder' | 'window';
}

export interface ReplayTimelineBarProps {
  /** Начало дня, ms */
  dayFromMs: number;
  /** Конец дня, ms */
  dayToMs: number;
  /** Сегменты сделок (initial; hot path — setCoverage) */
  tradesCoverage?: readonly ReplayCoverageSegment[];
  /** Сегменты стаканов (initial; hot path — setCoverage) */
  orderbooksCoverage?: readonly ReplayCoverageSegment[];
  /** Playhead, ms (initial / редкий sync; тики — setPlayheadMs) */
  playheadMs: number;
  /** Seek */
  onSeekMs: (ms: number) => void;
  /**
   * Дебаунс seek при драге, мс (по умолчанию 250 — для тяжёлого реплея).
   * 0 — обновлять сразу во время scrub.
   */
  scrubSeekDebounceMs?: number;
  /** Disabled */
  disabled?: boolean;
  /**
   * Полоса покрытия стакана (по умолчанию true — реплей).
   * false — только сделки (кластерный график).
   */
  showOrderbookLane?: boolean;
  /** className */
  className?: string;
}

/** Imperative API таймлайна — playhead / покрытие без React. */
export interface ReplayTimelineBarHandle {
  /** Обновить playhead и перерисовать canvas */
  setPlayheadMs(ms: number): void;
  /**
   * Покрытие и зона догрузки по стримам — без React setState.
   * loadingFromMs стрима === null → штриховка этой полосы гаснет.
   */
  setCoverage(next: ReplayTimelineCoverageUpdate): void;
}

function formatLocalClock(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatViewSpan(spanMs: number): string {
  if (!(spanMs > 0)) return '—';
  const sec = Math.round(spanMs / 1000);
  if (sec < 60) return `${sec}с`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}м`;
  const hours = Math.floor(min / 60);
  const remMin = min % 60;
  return remMin > 0 ? `${hours}ч ${remMin}м` : `${hours}ч`;
}

/** Задержка apply seek при ручном драге таймлайна (стакан/график). */
const REPLAY_TIMELINE_SCRUB_SEEK_DEBOUNCE_MS = 250;

/**
 * Таймлайн дня на canvas: зум/скролл, покрытие, догрузка, получасные отсечки.
 * Горячий путь playhead — {@link ReplayTimelineBarHandle.setPlayheadMs}.
 */
const EMPTY_SEGS: readonly ReplayCoverageSegment[] = [];

export const ReplayTimelineBar = forwardRef<ReplayTimelineBarHandle, ReplayTimelineBarProps>(
  function ReplayTimelineBar(
    {
      dayFromMs,
      dayToMs,
      tradesCoverage = EMPTY_SEGS,
      orderbooksCoverage = EMPTY_SEGS,
      playheadMs,
      onSeekMs,
      scrubSeekDebounceMs = REPLAY_TIMELINE_SCRUB_SEEK_DEBOUNCE_MS,
      disabled,
      showOrderbookLane = true,
      className,
    },
    ref,
  ) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const layoutRef = useRef<ReplayTimelineCanvasLayout>(
    resolveReplayTimelineCanvasLayout(1, { showOrderbookLane }),
  );
  const daySpan = dayToMs - dayFromMs;

  const [viewFromMs, setViewFromMs] = useState(dayFromMs);
  const [viewToMs, setViewToMs] = useState(dayToMs);
  const viewRef = useRef({ fromMs: viewFromMs, toMs: viewToMs });
  viewRef.current = { fromMs: viewFromMs, toMs: viewToMs };

  const tradesCoverageRef = useRef(tradesCoverage);
  const orderbooksCoverageRef = useRef(orderbooksCoverage);
  const playheadRef = useRef(playheadMs);
  playheadRef.current = playheadMs;
  const tradesLoadingFromRef = useRef<number | null>(null);
  const tradesLoadingToRef = useRef<number | null>(null);
  const orderbooksLoadingFromRef = useRef<number | null>(null);
  const orderbooksLoadingToRef = useRef<number | null>(null);
  const orderbooksLoadingStyleRef = useRef<'remainder' | 'window'>('window');
  const disabledRef = useRef(Boolean(disabled));
  disabledRef.current = Boolean(disabled);
  const dayRef = useRef({ from: dayFromMs, to: dayToMs });
  dayRef.current = { from: dayFromMs, to: dayToMs };

  // Props → refs только при реальных данных (пустой prop не затирает setCoverage).
  useEffect(() => {
    if (tradesCoverage.length === 0) return;
    tradesCoverageRef.current = tradesCoverage;
  }, [tradesCoverage]);
  useEffect(() => {
    if (orderbooksCoverage.length === 0) return;
    orderbooksCoverageRef.current = orderbooksCoverage;
  }, [orderbooksCoverage]);

  const dragZoneRef = useRef<'overview' | 'track' | null>(null);
  const stripePhaseRef = useRef(0);
  const rafRef = useRef(0);
  /** RAF штриховки догрузки (imperative setCoverage). */
  const stripeRafRef = useRef(0);
  /** Локальный playhead во время драга (линия на canvas сразу, seek — с дебаунсом). */
  const scrubMsRef = useRef<number | null>(null);
  const seekDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSeekMsRef = useRef(onSeekMs);
  onSeekMsRef.current = onSeekMs;
  const scrubSeekDebounceMsRef = useRef(scrubSeekDebounceMs);
  scrubSeekDebounceMsRef.current =
    Number.isFinite(scrubSeekDebounceMs) && scrubSeekDebounceMs >= 0
      ? scrubSeekDebounceMs
      : REPLAY_TIMELINE_SCRUB_SEEK_DEBOUNCE_MS;
  const [scrubMs, setScrubMs] = useState<number | null>(null);
  /** Легенда «догрузка» — из imperative setCoverage. */
  const [loadingActive, setLoadingActive] = useState(false);

  const setView = useCallback((next: { fromMs: number; toMs: number }) => {
    setViewFromMs(next.fromMs);
    setViewToMs(next.toMs);
  }, []);

  const clearSeekDebounce = useCallback(() => {
    if (seekDebounceTimerRef.current == null) return;
    clearTimeout(seekDebounceTimerRef.current);
    seekDebounceTimerRef.current = null;
  }, []);

  /**
   * Seek без дебаунса (клавиатура, финальный flush после драга).
   */
  const seekImmediate = useCallback(
    (ms: number) => {
      clearSeekDebounce();
      scrubMsRef.current = null;
      setScrubMs(null);
      onSeekMsRef.current(ms);
    },
    [clearSeekDebounce],
  );

  /**
   * Ручной драг/клик по таймлайну: линия сразу; seek — сразу или с дебаунсом.
   */
  const seekFromScrub = useCallback(
    (ms: number) => {
      scrubMsRef.current = ms;
      setScrubMs(ms);
      clearSeekDebounce();
      const delay = scrubSeekDebounceMsRef.current;
      if (!(delay > 0)) {
        onSeekMsRef.current(ms);
        return;
      }
      seekDebounceTimerRef.current = setTimeout(() => {
        seekDebounceTimerRef.current = null;
        const target = scrubMsRef.current;
        if (target == null) return;
        onSeekMsRef.current(target);
      }, delay);
    },
    [clearSeekDebounce],
  );

  useEffect(() => {
    return () => clearSeekDebounce();
  }, [clearSeekDebounce]);

  /** При смене дня сразу весь день (синхронно в ref, чтобы follow не утащил старый зум). */
  useEffect(() => {
    const next = { fromMs: dayFromMs, toMs: dayToMs };
    viewRef.current = next;
    setView(next);
  }, [dayFromMs, dayToMs, setView]);

  /**
   * Follow playhead только в увеличенном окне.
   * На виде «весь день» окно не сужаем и не паним.
   */
  useEffect(() => {
    if (!(daySpan > 0)) return;
    const { fromMs, toMs } = viewRef.current;
    const span = toMs - fromMs;
    if (!(span > 0) || span >= daySpan - 1) return;
    const headMs = scrubMs ?? playheadMs;
    if (!Number.isFinite(headMs) || !(headMs > 0)) return;
    const next = followReplayTimelinePlayhead(fromMs, toMs, dayFromMs, dayToMs, headMs);
    if (next.fromMs === fromMs && next.toMs === toMs) return;
    setView(next);
  }, [dayFromMs, dayToMs, daySpan, playheadMs, scrubMs, setView]);

  const viewSpan = viewToMs - viewFromMs;

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const layout = layoutRef.current;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintReplayTimelineCanvas(ctx, {
      layout,
      dayFromMs: dayRef.current.from,
      dayToMs: dayRef.current.to,
      viewFromMs: viewRef.current.fromMs,
      viewToMs: viewRef.current.toMs,
      tradesCoverage: tradesCoverageRef.current,
      orderbooksCoverage: orderbooksCoverageRef.current,
      playheadMs: scrubMsRef.current ?? playheadRef.current,
      tradesLoadingFromMs: tradesLoadingFromRef.current,
      tradesLoadingToMs: tradesLoadingToRef.current,
      orderbooksLoadingFromMs: orderbooksLoadingFromRef.current,
      orderbooksLoadingToMs: orderbooksLoadingToRef.current,
      orderbooksLoadingStyle: orderbooksLoadingStyleRef.current,
      disabled: disabledRef.current,
      stripePhase: stripePhaseRef.current,
    });
  }, []);

  const stopStripeLoop = useCallback(() => {
    if (stripeRafRef.current) {
      cancelAnimationFrame(stripeRafRef.current);
      stripeRafRef.current = 0;
    }
  }, []);

  const startStripeLoop = useCallback(() => {
    if (stripeRafRef.current) return;
    const loop = () => {
      stripePhaseRef.current = (stripePhaseRef.current + 0.02) % 1;
      paint();
      stripeRafRef.current = requestAnimationFrame(loop);
    };
    stripeRafRef.current = requestAnimationFrame(loop);
  }, [paint]);

  useImperativeHandle(ref, () => ({
    setPlayheadMs(ms: number) {
      playheadRef.current = ms;
      if (scrubMsRef.current == null) {
        const { fromMs, toMs } = viewRef.current;
        const day = dayRef.current;
        const daySpanNow = day.to - day.from;
        const viewSpanNow = toMs - fromMs;
        // Весь день — не двигаем окно; иначе follow только при зуме
        if (daySpanNow > 0 && viewSpanNow < daySpanNow - 1) {
          const next = followReplayTimelinePlayhead(fromMs, toMs, day.from, day.to, ms);
          if (next.fromMs !== fromMs || next.toMs !== toMs) {
            viewRef.current = next;
          }
        }
      }
      paint();
    },
    setCoverage(next) {
      if (next.tradesCoverage !== undefined) {
        tradesCoverageRef.current = next.tradesCoverage;
      } else if (next.coverage !== undefined) {
        tradesCoverageRef.current = next.coverage;
      }
      if (next.orderbooksCoverage !== undefined) {
        orderbooksCoverageRef.current = next.orderbooksCoverage;
      } else if (next.coverage !== undefined) {
        orderbooksCoverageRef.current = next.coverage;
      }
      if (next.tradesLoadingFromMs !== undefined) {
        tradesLoadingFromRef.current = next.tradesLoadingFromMs;
      }
      if (next.tradesLoadingToMs !== undefined) {
        tradesLoadingToRef.current = next.tradesLoadingToMs;
      }
      if (next.orderbooksLoadingFromMs !== undefined) {
        orderbooksLoadingFromRef.current = next.orderbooksLoadingFromMs;
      }
      if (next.orderbooksLoadingToMs !== undefined) {
        orderbooksLoadingToRef.current = next.orderbooksLoadingToMs;
      }
      if (next.orderbooksLoadingStyle !== undefined) {
        orderbooksLoadingStyleRef.current = next.orderbooksLoadingStyle;
      }
      const anyLoading =
        tradesLoadingFromRef.current != null || orderbooksLoadingFromRef.current != null;
      if (!anyLoading) {
        stopStripeLoop();
        setLoadingActive(false);
      } else {
        startStripeLoop();
        setLoadingActive(true);
      }
      paint();
    },
  }));

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const resize = () => {
      const w = Math.max(1, Math.floor(wrap.clientWidth));
      const layout = resolveReplayTimelineCanvasLayout(w, { showOrderbookLane });
      layoutRef.current = layout;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.floor(layout.width * dpr);
      canvas.height = Math.floor(layout.height * dpr);
      canvas.style.width = `${layout.width}px`;
      canvas.style.height = `${layout.height}px`;
      paint();
    };

    resize();
    const ro =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
    ro?.observe(wrap);
    return () => ro?.disconnect();
  }, [paint, showOrderbookLane]);

  useEffect(() => {
    paint();
  }, [
    paint,
    viewFromMs,
    viewToMs,
    scrubMs,
    tradesCoverage,
    orderbooksCoverage,
    disabled,
    dayFromMs,
    dayToMs,
  ]);
  // playheadMs намеренно не в deps — тики идут через setPlayheadMs.

  const seekTrackAtClientX = useCallback(
    (clientX: number, preferMark: boolean) => {
      const canvas = canvasRef.current;
      if (!canvas || disabled) return;
      const rect = canvas.getBoundingClientRect();
      if (!(rect.width > 0)) return;
      const x = clientX - rect.left;
      const { fromMs, toMs } = viewRef.current;
      const span = toMs - fromMs;
      if (!(span > 0)) return;
      if (preferMark) {
        const marks = buildReplayTimelineMarkHits(fromMs, toMs, layoutRef.current.width);
        const hit = hitReplayTimelineMark(marks, x);
        if (hit != null) {
          seekFromScrub(hit);
          return;
        }
      }
      const ratio = Math.min(1, Math.max(0, x / rect.width));
      seekFromScrub(fromMs + ratio * span);
    },
    [disabled, seekFromScrub],
  );

  const seekOverviewAtClientX = useCallback(
    (clientX: number) => {
      const canvas = canvasRef.current;
      if (!canvas || disabled) return;
      const { from: dFrom, to: dTo } = dayRef.current;
      const span = dTo - dFrom;
      if (!(span > 0)) return;
      const rect = canvas.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const centerMs = dFrom + ratio * span;
      const { fromMs, toMs } = viewRef.current;
      const half = (toMs - fromMs) / 2;
      setView(panReplayTimelineView(centerMs - half, centerMs + half, dFrom, dTo, 0));
      seekFromScrub(centerMs);
    },
    [disabled, seekFromScrub, setView],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const onWheel = (e: WheelEvent) => {
      if (disabledRef.current) return;
      const { from: dFrom, to: dTo } = dayRef.current;
      if (!(dTo > dFrom)) return;
      e.preventDefault();
      const { fromMs, toMs } = viewRef.current;
      if (e.shiftKey) {
        const span = toMs - fromMs;
        const delta = (e.deltaY !== 0 ? e.deltaY : e.deltaX) * span * 0.0015;
        setView(panReplayTimelineView(fromMs, toMs, dFrom, dTo, delta));
        return;
      }
      const rect = canvas.getBoundingClientRect();
      const ratio =
        rect.width > 0 ? Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)) : 0.5;
      const anchorMs = fromMs + ratio * (toMs - fromMs);
      setView(
        zoomReplayTimelineView({
          viewFromMs: fromMs,
          viewToMs: toMs,
          dayFromMs: dFrom,
          dayToMs: dTo,
          anchorMs,
          factor: replayTimelineZoomFactorFromWheel(e.deltaY),
        }),
      );
    };

    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [setView]);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const zone = hitReplayTimelineZone(layoutRef.current, y);
    if (!zone) return;
    dragZoneRef.current = zone;
    canvas.setPointerCapture(e.pointerId);
    if (zone === 'overview') seekOverviewAtClientX(e.clientX);
    else seekTrackAtClientX(e.clientX, true);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled || !dragZoneRef.current) return;
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    if (dragZoneRef.current === 'overview') seekOverviewAtClientX(e.clientX);
    else seekTrackAtClientX(e.clientX, false);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const wasScrubbing = dragZoneRef.current != null;
    dragZoneRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (wasScrubbing && scrubMsRef.current != null) {
      seekImmediate(scrubMsRef.current);
    }
  };

  const onZoomButton = (direction: 'in' | 'out') => {
    if (disabled || !(daySpan > 0)) return;
    const { fromMs, toMs } = viewRef.current;
    const anchorMs =
      Number.isFinite(playheadMs) && playheadMs > 0 ? playheadMs : (fromMs + toMs) / 2;
    setView(
      zoomReplayTimelineView({
        viewFromMs: fromMs,
        viewToMs: toMs,
        dayFromMs,
        dayToMs,
        anchorMs,
        factor: direction === 'in' ? 1 / 1.5 : 1.5,
      }),
    );
  };

  const onResetZoom = () => {
    setView({ fromMs: dayFromMs, toMs: dayToMs });
  };

  const canvasHeight = useMemo(
    () => resolveReplayTimelineCanvasLayout(100, { showOrderbookLane }).height,
    [showOrderbookLane],
  );
  const displayPlayheadMs = scrubMs ?? playheadMs;

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-3 rounded-sm bg-sky-400/50" />
          сделки
        </span>
        {showOrderbookLane ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-3 rounded-sm bg-emerald-500/45" />
            буфер стакана
          </span>
        ) : null}
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-3 rounded-sm bg-muted/40 ring-1 ring-border" />
          нет данных
        </span>
        {loadingActive ? (
          <span className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400">
            <span className="inline-block h-2.5 w-3 rounded-sm bg-amber-500/50" />
            догрузка
          </span>
        ) : null}
        <span className="text-muted-foreground/80">
          колёсико — зум · Shift+колёсико — сдвиг · окно {formatViewSpan(viewSpan)}
        </span>
      </div>

      <div
        ref={wrapRef}
        className={cn('w-full touch-none select-none', disabled ? 'opacity-50' : '')}
        style={{ height: canvasHeight }}
      >
        <canvas
          ref={canvasRef}
          role="slider"
          aria-valuemin={viewFromMs}
          aria-valuemax={viewToMs}
          aria-valuenow={displayPlayheadMs}
          aria-label="Таймлайн реплея (колёсико — зум, Shift+колёсико — сдвиг, клик по отсечке — переход)"
          tabIndex={disabled ? -1 : 0}
          className={cn(
            'block w-full rounded-[2px] bg-card',
            disabled ? 'cursor-not-allowed' : 'cursor-pointer',
          )}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={(e) => {
            if (disabled || !(viewSpan > 0)) return;
            const step = e.shiftKey ? 60_000 : 5_000;
            if (e.key === 'ArrowLeft') {
              e.preventDefault();
              seekImmediate(Math.max(dayFromMs, displayPlayheadMs - step));
            } else if (e.key === 'ArrowRight') {
              e.preventDefault();
              seekImmediate(Math.min(dayToMs, displayPlayheadMs + step));
            } else if (e.key === '+' || e.key === '=') {
              e.preventDefault();
              onZoomButton('in');
            } else if (e.key === '-' || e.key === '_') {
              e.preventDefault();
              onZoomButton('out');
            } else if (e.key === '0') {
              e.preventDefault();
              onResetZoom();
            }
          }}
        />
      </div>

      <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-muted-foreground">
        <span>{formatLocalClock(viewFromMs)}</span>
        <span className="text-foreground">{formatLocalClock(displayPlayheadMs)}</span>
        <span>{formatLocalClock(viewToMs)}</span>
      </div>
    </div>
  );
  },
);
