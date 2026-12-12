// @ts-nocheck
import type React from 'react';

/** Состояние pinned тултипа mark / timescale / execution. */
export interface ChartPinnedMarkTooltipState {
  /** Id маркера / shape. */
  id: string;
  /** Текст (простой или multi-line). */
  text: string;
  /** X относительно контейнера графика. */
  x: number;
  /** Y относительно контейнера графика. */
  y: number;
  /** Новость BCS — кастомный тултип с кликабельной ссылкой. */
  news?: {
    /** Заголовок. */
    title: string;
    /** Рубрика · время. */
    meta: string;
    /** Анонс. */
    announce: string;
    /** Ссылка. */
    href: string;
    /** Акцент слева. */
    accentColor: string;
  };
}

/** Опции стиля pinned-тултипа. */
export interface BuildPinnedMarkTooltipBoxStyleOptions {
  /** Компактный box (карточка крупной сделки). */
  compact?: boolean;
}

/**
 * Позиционирует box тултипа относительно overlay root.
 */
export function buildPinnedMarkTooltipBoxStyle(
  x: number,
  y: number,
  rootWidth: number,
  rootHeight: number,
  options?: BuildPinnedMarkTooltipBoxStyleOptions,
): React.CSSProperties {
  const pad = 8;
  const placeAbove = y > 72;
  const left = Math.min(Math.max(x, pad), Math.max(pad, rootWidth - pad));
  const top = placeAbove ? Math.max(y - pad, pad) : Math.min(y + pad, Math.max(pad, rootHeight - pad));
  const compact = options?.compact === true;
  return {
    left,
    top,
    transform: placeAbove ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
    /** Палитра как у TV popup (`tw-chart-theme.css`). */
    background: '#16171a',
    border: compact ? '1px solid var(--tmp-2a2a2a)' : '1px solid var(--tmp-303030)',
    borderRadius: compact ? 10 : 4,
    boxShadow: '0 2px 4px rgba(0, 0, 0, 0.45)',
    color: '#dbdbdb',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif',
    fontFeatureSettings: '"tnum" on, "lnum" on',
    fontSize: 13,
    lineHeight: '18px',
    padding: compact ? '12px 14px' : '8px 12px',
    minWidth: compact ? undefined : '16rem',
    maxWidth: 'min(90%, 40rem)',
  };
}
