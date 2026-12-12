// @ts-nocheck
import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { ReplayChartDrawingTool } from './ReplayTradesChart';

import { readCssVar } from '../../lib/css-color';
/**
 * Палитра тулбара = `public/assets/charting_library/tw-chart-theme.css`.
 */
const TV = {
  /** --tv-color-pane-background */
  bg: '#101014',
  /** --tv-color-toolbar-divider-background */
  border: readCssVar('--tmp-303030', '#303030'),
  /** --tv-color-toolbar-button-text */
  icon: '#adb1b8',
  /** --tv-color-toolbar-button-text-hover */
  iconHover: '#ffffff',
  /** --tv-color-toolbar-button-text-active */
  active: '#ff9c2e',
  /** --tv-color-toolbar-button-text-active-hover */
  activeHover: readCssVar('--tmp-ffc35c', '#ffc35c'),
  /** --tv-color-popup-element-hint-text (disabled) */
  disabled: '#8c8c8c',
  /** --tv-color-popup-background */
  handleBg: '#16171a',
  /** --tv-color-popup-element-background-hover */
  hoverBg: 'rgba(192, 210, 231, 0.12)',
} as const;

interface ToolbarButtonProps {
  /** title */
  title: string;
  /** активен */
  active?: boolean;
  /** disabled */
  disabled?: boolean;
  /** click */
  onClick?: () => void;
  /** children — SVG */
  children: React.ReactNode;
}

/**
 * Кнопка тулбара (иконка без подписи).
 */
function ToolbarButton({ title, active, disabled, onClick, children }: ToolbarButtonProps) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-sm transition-colors',
        'disabled:cursor-not-allowed',
      )}
      style={{
        color: disabled ? TV.disabled : active ? TV.active : TV.icon,
        background: 'transparent',
      }}
      onMouseEnter={(e) => {
        if (disabled) return;
        e.currentTarget.style.color = active ? TV.activeHover : TV.iconHover;
        e.currentTarget.style.background = TV.hoverBg;
      }}
      onMouseLeave={(e) => {
        if (disabled) return;
        e.currentTarget.style.color = active ? TV.active : TV.icon;
        e.currentTarget.style.background = 'transparent';
      }}
    >
      {children}
    </button>
  );
}

/** Разделитель секций. */
function ToolbarDivider() {
  return <div className="my-1 h-px w-5 shrink-0" style={{ background: TV.border }} />;
}

/** Перекрестие (курсор) — как на Bybit/TV. */
function IconCrosshair({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" className={className} fill="none" stroke="currentColor" strokeWidth="1.6">
      <path
        d="M14 3.5v7M14 17.5v7M3.5 14h7M17.5 14h7"
        strokeLinecap="round"
        strokeDasharray="1.8 1.8"
      />
    </svg>
  );
}

/** Линия с якорями (trend line). */
function IconTrendLine({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" className={className} fill="none" stroke="currentColor" strokeWidth="1.5">
      <line x1="6" y1="20" x2="22" y2="8" strokeLinecap="round" />
      <circle cx="6" cy="20" r="2.25" />
      <circle cx="22" cy="8" r="2.25" />
    </svg>
  );
}

/** Бесконечная горизонтальная линия. */
function IconHorizontalLine({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" className={className} fill="none" stroke="currentColor" strokeWidth="1.5">
      <line x1="3" y1="14" x2="25" y2="14" strokeLinecap="round" />
      <rect x="12" y="11.5" width="4" height="5" rx="0.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Прямоугольник. */
function IconRectangle({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" className={className} fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="6" y="8" width="16" height="12" rx="0.5" />
      <circle cx="6" cy="8" r="1.75" />
      <circle cx="22" cy="8" r="1.75" />
      <circle cx="6" cy="20" r="1.75" />
      <circle cx="22" cy="20" r="1.75" />
    </svg>
  );
}

/** Горизонтальные уровни (fib-like). */
function IconLevels({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" className={className} fill="none" stroke="currentColor" strokeWidth="1.5">
      <line x1="5" y1="8" x2="23" y2="8" strokeLinecap="round" />
      <line x1="7" y1="14" x2="21" y2="14" strokeLinecap="round" />
      <line x1="5" y1="20" x2="23" y2="20" strokeLinecap="round" />
      <circle cx="23" cy="8" r="1.75" />
      <circle cx="21" cy="14" r="1.75" />
      <circle cx="23" cy="20" r="1.75" />
    </svg>
  );
}

/** Профиль объёма. */
function IconVolumeProfile({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" className={className} fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M5 6h10M5 11h16M5 16h12M5 21h8" strokeLinecap="round" />
    </svg>
  );
}

/** Авто-наклонки. */
function IconAutoTrend({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" className={className} fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M5 19l6-5 4 3 8-9" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M17 8h6v6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** ATR / волатильность. */
function IconAtr({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" className={className} fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M5 18c2-6 4-10 5.5-10S14 16 15.5 16 19 8 23 8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Открытый интерес. */
function IconOi({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" className={className} fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M5 20V10M11 20V7M17 20v-8M23 20V9" strokeLinecap="round" />
    </svg>
  );
}

export interface ReplayChartToolbarProps {
  /** Свёрнут */
  collapsed: boolean;
  /** Свернуть / развернуть */
  onCollapsedChange: (collapsed: boolean) => void;
  /** Инструмент рисования */
  drawingTool: ReplayChartDrawingTool;
  /** Смена инструмента */
  onDrawingToolChange: (tool: ReplayChartDrawingTool) => void;
  /** Профиль объёма */
  volumeProfileActive: boolean;
  /** Toggle профиля */
  onVolumeProfileToggle: () => void;
  /** Круглые уровни активны / диалог */
  levelsActive: boolean;
  /** Открыть уровни */
  onLevelsClick: () => void;
  /** Наклонки активны / диалог */
  trendlinesActive: boolean;
  /** Открыть наклонки */
  onTrendlinesClick: () => void;
  /** ATR активен / диалог */
  atrActive: boolean;
  /** Открыть ATR */
  onAtrClick: () => void;
  /** OI активен */
  oiActive: boolean;
  /** Toggle OI */
  onOiToggle: () => void;
  /** Уровни / наклонки / ATR disabled */
  symbolToolsDisabled?: boolean;
  /** OI disabled */
  oiDisabled?: boolean;
  /** title для OI */
  oiTitle?: string;
  /** className */
  className?: string;
}

/**
 * Вертикальный тулбар графика реплея — дизайн Bybit / TradingView Dark.
 */
export function ReplayChartToolbar({
  collapsed,
  onCollapsedChange,
  drawingTool,
  onDrawingToolChange,
  volumeProfileActive,
  onVolumeProfileToggle,
  levelsActive,
  onLevelsClick,
  trendlinesActive,
  onTrendlinesClick,
  atrActive,
  onAtrClick,
  oiActive,
  onOiToggle,
  symbolToolsDisabled,
  oiDisabled,
  oiTitle = 'Открытый интерес',
  className,
}: ReplayChartToolbarProps) {
  const cursorActive = drawingTool === 'none' && !volumeProfileActive;

  if (collapsed) {
    return (
      <div
        className={cn('relative z-10 flex h-full w-0 shrink-0 flex-col self-stretch', className)}
        style={{ background: TV.bg }}
      >
        <button
          type="button"
          title="Показать панель"
          onClick={() => onCollapsedChange(false)}
          className="absolute bottom-1 left-0 z-20 flex h-10 w-4 cursor-pointer items-center justify-center rounded-r-md border border-l-0"
          style={{
            background: TV.handleBg,
            borderColor: TV.border,
            color: TV.icon,
          }}
        >
          <ChevronRight className="h-3 w-3" />
        </button>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'relative z-10 flex h-full w-[42px] shrink-0 flex-col items-center self-stretch rounded-l-[2px] py-1',
        className,
      )}
      style={{ background: TV.bg }}
    >
      <ToolbarButton
        title="Курсор"
        active={cursorActive}
        onClick={() => {
          onDrawingToolChange('none');
          if (volumeProfileActive) onVolumeProfileToggle();
        }}
      >
        <IconCrosshair className="h-[22px] w-[22px]" />
      </ToolbarButton>

      <ToolbarButton
        title="Линия: два клика"
        active={drawingTool === 'curve'}
        onClick={() => {
          if (volumeProfileActive) onVolumeProfileToggle();
          onDrawingToolChange(drawingTool === 'curve' ? 'none' : 'curve');
        }}
      >
        <IconTrendLine className="h-[22px] w-[22px]" />
      </ToolbarButton>

      <ToolbarButton
        title="Горизонталь: клик или Alt+H"
        active={drawingTool === 'level'}
        onClick={() => {
          if (volumeProfileActive) onVolumeProfileToggle();
          onDrawingToolChange(drawingTool === 'level' ? 'none' : 'level');
        }}
      >
        <IconHorizontalLine className="h-[22px] w-[22px]" />
      </ToolbarButton>

      <ToolbarButton
        title="Прямоугольник: два клика"
        active={drawingTool === 'rectangle'}
        onClick={() => {
          if (volumeProfileActive) onVolumeProfileToggle();
          onDrawingToolChange(drawingTool === 'rectangle' ? 'none' : 'rectangle');
        }}
      >
        <IconRectangle className="h-[22px] w-[22px]" />
      </ToolbarButton>

      <ToolbarButton
        title="Профиль объёма"
        active={volumeProfileActive}
        onClick={() => {
          onDrawingToolChange('none');
          onVolumeProfileToggle();
        }}
      >
        <IconVolumeProfile className="h-[22px] w-[22px]" />
      </ToolbarButton>

      <ToolbarDivider />

      <ToolbarButton
        title="Круглые уровни"
        active={levelsActive}
        disabled={symbolToolsDisabled}
        onClick={onLevelsClick}
      >
        <IconLevels className="h-[22px] w-[22px]" />
      </ToolbarButton>

      <ToolbarButton
        title="Авто-наклонки"
        active={trendlinesActive}
        disabled={symbolToolsDisabled}
        onClick={onTrendlinesClick}
      >
        <IconAutoTrend className="h-[22px] w-[22px]" />
      </ToolbarButton>

      <ToolbarButton
        title="ATR"
        active={atrActive}
        disabled={symbolToolsDisabled}
        onClick={onAtrClick}
      >
        <IconAtr className="h-[22px] w-[22px]" />
      </ToolbarButton>

      <ToolbarButton
        title={oiTitle}
        active={oiActive}
        disabled={oiDisabled}
        onClick={onOiToggle}
      >
        <IconOi className="h-[22px] w-[22px]" />
      </ToolbarButton>

      <button
        type="button"
        title="Скрыть панель"
        onClick={() => onCollapsedChange(true)}
        className="absolute -right-3 bottom-1 z-20 flex h-10 w-3.5 cursor-pointer items-center justify-center rounded-r-md border border-l-0"
        style={{
          background: TV.handleBg,
          borderColor: TV.border,
          color: TV.icon,
        }}
      >
        <ChevronLeft className="h-3 w-3" />
      </button>
    </div>
  );
}
