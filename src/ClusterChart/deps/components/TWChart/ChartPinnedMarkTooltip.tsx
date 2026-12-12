import React from 'react';
import {
  formatMarkVolume,
  formatSizeTooltipPoints,
  formatSizeTooltipPrice,
  formatSizeTooltipPriceRange,
  formatSizeTooltipTime,
  parseSectionedMarkTooltip,
  type ChartSizeTooltipCard,
} from '../chart-bar-marks';
import {
  LARGEST_SIZE_ZONE_RESISTANCE_TITLE,
  LARGEST_SIZE_ZONE_SUPPORT_TITLE,
} from '../chart-large-size-zones';
import { TW_CHART_THEME_COLORS } from '../tw-chart-theme';
import { buildPinnedMarkTooltipBoxStyle, type ChartPinnedMarkTooltipState } from './chart-pinned-mark-tooltip';

import { readCssVar } from '../../lib/css-color';
export interface ChartPinnedMarkTooltipProps {
  /** Состояние pinned тултипа. */
  state: ChartPinnedMarkTooltipState;
  /** Ширина overlay root (clientWidth). */
  rootWidth: number;
  /** Высота overlay root (clientHeight). */
  rootHeight: number;
  /** Ref DOM-узла тултипа. */
  elRef: React.RefObject<HTMLDivElement | null>;
}

/** Иконка зигзага (как в макете SQUEEZE). */
function SqueezeZigzagIcon({ down }: { down: boolean }): React.ReactElement {
  const d = down ? 'M1 2.5 L4 9 L7 4 L10.5 10 L13 5' : 'M1 9.5 L4 3 L7 8 L10.5 2 L13 7';
  return (
    <svg width="14" height="12" viewBox="0 0 14 12" fill="none" aria-hidden>
      <path d={d} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Карточка Size / ASK·BID ICE / вставка-айс: цена, stop, дисконт/айс или Size.
 */
function ChartSizeTooltipCardView({ card }: { card: ChartSizeTooltipCard }): React.ReactElement {
  const isSell = card.side === 'sell';
  const isInsertion = card.kind === 'insertion';
  const hasIceLink =
    card.iceTotalVolume != null && Number.isFinite(card.iceTotalVolume) && card.iceTotalVolume > 0;
  /** Голубой как заливка айс на кластере */
  const iceColor = readCssVar('--tmp-0ea5e9', '#0ea5e9');
  /** Золотой заголовок вставки (как круг I на графике) */
  const insertionColor = readCssVar('--tmp-f59e0b', '#f59e0b');
  const sideAccent = isSell ? TW_CHART_THEME_COLORS.destructive : TW_CHART_THEME_COLORS.success;
  const accent = isInsertion ? insertionColor : hasIceLink ? iceColor : sideAccent;
  const titleLabel = isInsertion
    ? 'Вставка'
    : hasIceLink
      ? isSell
        ? 'ASK ICE'
        : 'BID ICE'
      : `${isSell ? 'SELL' : 'BUY'} SQUEEZE`;
  const hasPrice = card.priceFrom > 0 || card.priceTo > 0;
  const priceLabel = hasPrice
    ? formatSizeTooltipPriceRange(card.priceFrom, card.priceTo)
    : null;
  const stopPrice =
    card.stopPrice != null && Number.isFinite(card.stopPrice) && card.stopPrice > 0
      ? card.stopPrice
      : 0;
  const stopLabel = stopPrice > 0 ? formatSizeTooltipPrice(stopPrice) : '';
  const iceSweep =
    hasIceLink && card.iceSweepVolume != null && card.iceSweepVolume > 0
      ? card.iceSweepVolume
      : 0;
  const iceFill =
    hasIceLink && iceSweep > 0 ? Math.max(0, card.iceTotalVolume! - iceSweep) : 0;
  const muted = 'var(--tmp-888888)';
  const iceFromLabel =
    card.iceFromMs != null && card.iceFromMs > 0 ? formatSizeTooltipTime(card.iceFromMs) : '';
  const iceToLabel =
    card.iceToMs != null && card.iceToMs > 0 ? formatSizeTooltipTime(card.iceToMs) : '';
  const hasIceWindow = Boolean(iceFromLabel && iceToLabel && iceFromLabel !== iceToLabel);
  const timeLabel =
    !hasIceWindow && card.timeMs != null && card.timeMs > 0
      ? formatSizeTooltipTime(card.timeMs)
      : '';
  let volumeBlock: React.ReactNode;
  if (hasIceLink) {
    volumeBlock = (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 12, lineHeight: '16px' }}>
        <div style={{ color: muted }}>Всего {formatMarkVolume(card.iceTotalVolume!)}:</div>
        {iceSweep > 0 ? (
          <div style={{ color: sideAccent, fontVariantNumeric: 'tabular-nums', paddingLeft: 2 }}>
            – {formatMarkVolume(iceSweep)} Дисконт
          </div>
        ) : null}
        {iceFill > 0 ? (
          <div style={{ color: iceColor, fontVariantNumeric: 'tabular-nums', paddingLeft: 2 }}>
            – {formatMarkVolume(iceFill)} Айс
          </div>
        ) : null}
      </div>
    );
  } else {
    const sizeParts = [`Size ${formatMarkVolume(card.volume)}`];
    if (card.printCount != null && card.printCount > 0) {
      sizeParts.push(`×${card.printCount}`);
    }
    volumeBlock = (
      <div style={{ color: muted, fontSize: 12, lineHeight: '16px' }}>{sizeParts.join(' · ')}</div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 148 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          fontSize: 12,
          fontWeight: 500,
          letterSpacing: '0.02em',
          textTransform: 'uppercase',
        }}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            color: accent,
          }}
        >
          <SqueezeZigzagIcon down={isSell} />
          {titleLabel}
        </span>
        <span
          style={{
            color: sideAccent,
            fontVariantNumeric: 'tabular-nums',
            whiteSpace: 'nowrap',
          }}
        >
          {formatSizeTooltipPoints(card.points)}
        </span>
      </div>
      {stopLabel ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            gap: 8,
            padding: '6px 8px',
            borderRadius: 6,
            background: 'rgba(14, 165, 233, 0.14)',
            border: '1px solid rgba(14, 165, 233, 0.35)',
          }}
        >
          <span
            style={{
              color: iceColor,
              fontSize: 10,
              fontWeight: 600,
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
            }}
          >
            {isInsertion ? 'Айс' : 'Стоп'}
          </span>
          <span
            style={{
              color: '#ffffff',
              fontWeight: 700,
              fontVariantNumeric: 'tabular-nums',
              fontSize: 14,
            }}
          >
            {stopLabel}
          </span>
        </div>
      ) : null}
      {priceLabel ? (
        <div
          style={{
            color: stopLabel ? '#c5c8ce' : '#ffffff',
            fontSize: stopLabel ? 13 : 15,
            fontWeight: stopLabel ? 600 : 700,
            fontVariantNumeric: 'tabular-nums',
            lineHeight: '20px',
          }}
        >
          {priceLabel}
        </div>
      ) : null}
      {hasIceWindow ? (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            color: muted,
            fontSize: 12,
            lineHeight: '16px',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          <div>
            {iceFromLabel} → {iceToLabel}
          </div>
        </div>
      ) : timeLabel ? (
        <div
          style={{
            color: muted,
            fontSize: 12,
            lineHeight: '16px',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {timeLabel}
        </div>
      ) : null}
      {volumeBlock}
    </div>
  );
}

/**
 * Тултип зоны крупнейших sizes: заголовок Поддержка / Сопротивление.
 */
function renderLargestSizeZoneTooltip(text: string): React.ReactNode | null {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const title = lines[0];
  if (title !== LARGEST_SIZE_ZONE_SUPPORT_TITLE && title !== LARGEST_SIZE_ZONE_RESISTANCE_TITLE) {
    return null;
  }
  const titleColor =
    title === LARGEST_SIZE_ZONE_SUPPORT_TITLE
      ? TW_CHART_THEME_COLORS.success
      : TW_CHART_THEME_COLORS.destructive;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, whiteSpace: 'normal' }}>
      <div style={{ color: titleColor, fontWeight: 700 }}>{title}</div>
      {lines.slice(1).map((line, index) => (
        <div key={`size-zone-${index}`} style={{ color: 'var(--bds-non-vip)' }}>
          {line}
        </div>
      ))}
    </div>
  );
}

/** Контент тултипа (новость / BUY-SELL / TWAP-Sizes / зоны sizes). */
function ChartPinnedMarkTooltipBody({ state }: { state: ChartPinnedMarkTooltipState }): React.ReactNode {
  if (state.news) {
    const { title, meta, announce, href, accentColor } = state.news;
    const accent =
      accentColor === 'orange' ? readCssVar('--tmp-ff9800', '#ff9800') : accentColor === 'olive' ? readCssVar('--tmp-808000', '#808000') : accentColor === 'blue' ? readCssVar('--tmp-2962ff', '#2962ff') : accentColor;
    return (
      <div
        style={{
          whiteSpace: 'normal',
          borderLeft: `3px solid ${accent}`,
          paddingLeft: 10,
          marginLeft: -4,
        }}
      >
        <div style={{ color: '#dbdbdb', fontWeight: 600 }}>{title}</div>
        {meta ? <div style={{ color: 'var(--bds-non-vip)', marginTop: 4 }}>{meta}</div> : null}
        {announce ? <div style={{ color: 'var(--bds-non-vip)', marginTop: 4 }}>{announce}</div> : null}
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              color: 'var(--tmp-2962ff)',
              display: 'inline-block',
              marginTop: 8,
              wordBreak: 'break-all',
              textDecoration: 'underline',
            }}
          >
            {href}
          </a>
        ) : null}
      </div>
    );
  }

  const parsed = parseSectionedMarkTooltip(state.text);
  /**
   * Шапка «TWAP» только при явном sectioned-формате bar marks (`TWAP` / `Sizes`).
   * Иначе plain-тултипы зон sizes / ice попадали в twapLines и ошибочно назывались TWAP.
   */
  const hasExplicitSectionHeaders = state.text.split('\n').some((line) => {
    const trimmed = line.trim();
    return trimmed === 'TWAP' || trimmed === 'Sizes';
  });

  if (!hasExplicitSectionHeaders) {
    if (parsed.sizeCards.length > 0) {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, whiteSpace: 'normal' }}>
          {parsed.sizeCards.map((card, index) => (
            <ChartSizeTooltipCardView key={`size-${index}-${card.side}-${card.volume}`} card={card} />
          ))}
        </div>
      );
    }
    const sizeZoneTitle = renderLargestSizeZoneTooltip(state.text);
    if (sizeZoneTitle) return sizeZoneTitle;
    const match = /^(BUY|SELL)(.*)$/s.exec(state.text);
    if (!match) return state.text;
    const sideColor = match[1] === 'BUY' ? TW_CHART_THEME_COLORS.success : TW_CHART_THEME_COLORS.destructive;
    return (
      <>
        <span style={{ color: sideColor, fontWeight: 600 }}>{match[1]}</span>
        <span style={{ color: 'var(--bds-non-vip)' }}>{match[2]}</span>
      </>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, whiteSpace: 'normal' }}>
      {parsed.twapLines.length > 0 ? (
        <div>
          <div style={{ color: '#dbdbdb', fontWeight: 700, marginBottom: 2 }}>TWAP</div>
          {parsed.twapLines.map((line, index) => {
            const sideMatch = /^(BUY|SELL)(.*)$/.exec(line);
            if (!sideMatch) {
              return (
                <div key={`twap-${index}`} style={{ color: 'var(--bds-non-vip)' }}>
                  {line}
                </div>
              );
            }
            const sideColor = sideMatch[1] === 'BUY' ? TW_CHART_THEME_COLORS.success : TW_CHART_THEME_COLORS.destructive;
            return (
              <div key={`twap-${index}`}>
                <span style={{ color: sideColor, fontWeight: 600 }}>{sideMatch[1]}</span>
                <span style={{ color: 'var(--bds-non-vip)' }}>{sideMatch[2]}</span>
              </div>
            );
          })}
        </div>
      ) : null}
      {parsed.sizeCards.map((card, index) => (
        <ChartSizeTooltipCardView key={`size-${index}-${card.side}-${card.volume}`} card={card} />
      ))}
    </div>
  );
}

/** Pinned тултип bar/timescale mark (клик на графике). */
export function ChartPinnedMarkTooltip({ state, rootWidth, rootHeight, elRef }: ChartPinnedMarkTooltipProps): React.ReactElement {
  const parsed = !state.news ? parseSectionedMarkTooltip(state.text) : null;
  const sizeOnly = parsed != null && parsed.twapLines.length === 0 && parsed.sizeCards.length > 0;
  const style = buildPinnedMarkTooltipBoxStyle(state.x, state.y, rootWidth, rootHeight, {
    compact: sizeOnly,
  });
  return (
    <div
      ref={elRef}
      className="pointer-events-auto absolute z-[20] whitespace-pre-line"
      role="status"
      style={style}
      onClick={(e) => e.stopPropagation()}
    >
      <ChartPinnedMarkTooltipBody state={state} />
    </div>
  );
}
