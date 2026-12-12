// @ts-nocheck
import React, { useEffect, useMemo, useRef } from 'react';
import type { AlorServerSizeHit, AlorServerTwapPattern } from '../../api/private-ws/alor-moex.ws-client';
import { cn } from '../../lib/utils';
import { serverSizeHitKey } from './merge-server-sizes';
import { isServerTwapLive } from './server-twap-live';
import type { TwapTransferPeer } from './twap-transfers';
import {
  drawTwapList,
  hitTestTwapListTransfer,
  layoutTwapListSizeRows,
  layoutTwapListTwapRows,
  prepareTwapListCanvasContext,
  resolveTwapListCanvasTheme,
  syncTwapListCanvasSize,
  type TwapListCanvasLabels,
  type TwapListLayout,
} from './twap-list-canvas-draw';

export interface TwapListCanvasProps {
  /** Режим списка */
  mode: 'twap' | 'sizes';
  /** Видимые TWAP (уже отфильтрованы / page) */
  patterns: readonly AlorServerTwapPattern[];
  /** Видимые sizes */
  sizes: readonly AlorServerSizeHit[];
  /** Wall-clock для live */
  nowMs: number;
  /** Карта переливов */
  transferByKey: ReadonlyMap<string, TwapTransferPeer>;
  /** i18n-подписи */
  labels: TwapListCanvasLabels;
  /** Клик по тикеру перелива */
  onTransferSymbolClick?: (symbol: string) => void;
  /** Пустое состояние (текст) */
  emptyMessage?: string;
  /** className обёртки */
  className?: string;
}

/**
 * Canvas-список TWAP / Sizes — визуал и клики 1:1 с прежним DOM.
 */
export const TwapListCanvas: React.FC<TwapListCanvasProps> = ({
  mode,
  patterns,
  sizes,
  nowMs,
  transferByKey,
  labels,
  onTransferSymbolClick,
  emptyMessage,
  className,
}) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const layoutRef = useRef<TwapListLayout | null>(null);
  const labelsRef = useRef(labels);
  labelsRef.current = labels;
  const transferByKeyRef = useRef(transferByKey);
  transferByKeyRef.current = transferByKey;
  const nowMsRef = useRef(nowMs);
  nowMsRef.current = nowMs;
  const onTransferRef = useRef(onTransferSymbolClick);
  onTransferRef.current = onTransferSymbolClick;

  const isEmpty = mode === 'twap' ? patterns.length === 0 : sizes.length === 0;
  const hasLive = useMemo(
    () => mode === 'twap' && patterns.some((item) => isServerTwapLive(item, nowMs)),
    [mode, patterns, nowMs],
  );

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas || isEmpty) {
      layoutRef.current = null;
      return;
    }

    let frameId = 0;
    let disposed = false;
    const measureCtx = canvas.getContext('2d');
    if (!measureCtx) return;

    const paint = () => {
      if (disposed) return;
      /** clientWidth включает padding; контент уже уже из‑за pr под overlay-scrollbar. */
      const style = getComputedStyle(wrap);
      const padX =
        (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
      const cssW = Math.max(1, Math.floor(wrap.clientWidth - padX));
      const labelsNow = labelsRef.current;
      const layout =
        mode === 'twap'
          ? layoutTwapListTwapRows(
              patterns,
              cssW,
              nowMsRef.current,
              transferByKeyRef.current,
              labelsNow,
              measureCtx,
            )
          : layoutTwapListSizeRows(sizes, cssW, serverSizeHitKey);
      layoutRef.current = layout;

      const { dpr } = syncTwapListCanvasSize(canvas, layout.width, layout.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      prepareTwapListCanvasContext(ctx, dpr);
      const theme = resolveTwapListCanvasTheme(wrap);
      drawTwapList(ctx, layout, theme, labelsNow, nowMsRef.current);
    };

    const ro = new ResizeObserver(() => {
      paint();
    });
    ro.observe(wrap);
    /** Двойной rAF: после монтирования/смены вкладки clientWidth может быть 0 на первом кадре. */
    paint();
    frameId = window.requestAnimationFrame(() => {
      if (disposed) return;
      paint();
      if (!hasLive) return;
      const tick = () => {
        if (disposed) return;
        nowMsRef.current = Date.now();
        paint();
        frameId = window.requestAnimationFrame(tick);
      };
      frameId = window.requestAnimationFrame(tick);
    });

    return () => {
      disposed = true;
      ro.disconnect();
      if (frameId) window.cancelAnimationFrame(frameId);
    };
  }, [mode, patterns, sizes, hasLive, isEmpty]);

  /** Перерисовка при смене nowMs извне (live-часы страницы), если нет своего rAF. */
  useEffect(() => {
    if (hasLive || isEmpty) return;
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const layout = layoutRef.current;
    if (!wrap || !canvas || !layout) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { dpr } = syncTwapListCanvasSize(canvas, layout.width, layout.height);
    prepareTwapListCanvasContext(ctx, dpr);
    drawTwapList(ctx, layout, resolveTwapListCanvasTheme(wrap), labelsRef.current, nowMs);
  }, [nowMs, hasLive, isEmpty]);

  const onClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const layout = layoutRef.current;
    if (!canvas || !layout || !onTransferRef.current) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const hit = hitTestTwapListTransfer(layout.transferHits, x, y);
    if (hit) {
      onTransferRef.current(hit.symbol);
    }
  };

  const onMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const layout = layoutRef.current;
    if (!canvas || !layout) return;
    const rect = canvas.getBoundingClientRect();
    const hit = hitTestTwapListTransfer(layout.transferHits, e.clientX - rect.left, e.clientY - rect.top);
    canvas.style.cursor = hit ? 'pointer' : 'default';
  };

  if (isEmpty) {
    return (
      <div className={cn('flex h-40 items-center justify-center px-3 text-center text-sm text-muted-foreground', className)}>
        {emptyMessage}
      </div>
    );
  }

  return (
    <div
      ref={wrapRef}
      className={cn(
        /** pr: глобальный overlay-scrollbar не должен перекрывать строки canvas. */
        'h-full min-h-0 overflow-y-auto overscroll-contain pr-[var(--scrollbar-size)]',
        className,
      )}
    >
      <canvas ref={canvasRef} className="block w-full" onClick={onClick} onMouseMove={onMove} />
    </div>
  );
};
