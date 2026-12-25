// @ts-nocheck
import React, { useMemo } from 'react';
import { ChevronDown, ChevronUp, SendHorizontal, Star } from 'lucide-react';
import { List, type RowComponentProps } from 'react-window';
import { Input } from '@max89701/react-bybit-uikit/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@max89701/react-bybit-uikit/table';
import { FuturesSpotBadge } from '../../CryptoArbs/components/FuturesSpotBadge';
import { cn } from '../../lib/utils';
import { exchangeImgMap } from '../../utils';
import { formatNatrPercentCell, formatWindowTradeCountCell, type ScalpingNatrTimeframe } from './scalping-natr';
import { nextScalpingSortState, type ScalpingSortDir, type ScalpingSortKey } from './scalping-sort';
import {
  EXCHANGES,
  formatCompactNotionalUsdt,
  formatCompactOptionalNotional,
  formatListingDateCell,
  formatSpreadCell,
  formatWindowTurnoverCell,
  supportsScalpingListingDate,
  type MarketType,
  type ScalpingRow,
} from './scalping-ticker-rows';

/** Высота строки для virtual scroll (совпадает с TableRow h-[27px]). */
const VIRTUAL_ROW_HEIGHT_PX = 27;

/** Псевдо-котировка для {@link FuturesSpotBadge}: `.S` = спот (как на /arbs). */
function marketTypeToQuoteSymbolForBadge(market: MarketType): string {
  return market === 'spot' ? 'USDT.S' : 'USDT';
}

/**
 * Иконка биржи + бейдж F/S для колонки площадки.
 */
export function ScalpingVenueOptionLabel(props: { imgKey: string; name: string; market: MarketType; showName?: boolean }) {
  const { imgKey, name, market, showName = true } = props;
  const src = (exchangeImgMap as Record<string, string>)[imgKey];
  const showNameBlock = showName && name.length > 0;
  return (
    <span className="flex items-center gap-1.5 min-w-0 text-foreground">
      <FuturesSpotBadge quoteSymbol={marketTypeToQuoteSymbolForBadge(market)} />
      {src ? <img src={src} alt="" className="h-3.5 w-3.5 shrink-0 rounded-full" /> : null}
      {showNameBlock ? <span className="truncate text-xs">{name}</span> : null}
    </span>
  );
}

export interface ScalpingTickersTableProps {
  /** Строки (уже отсортированные снаружи или сырые — сортирует сам компонент, если sortControlled=false) */
  rows: ScalpingRow[];
  /** Загрузка тикеров */
  isLoading?: boolean;
  /** Загрузка NATR/оборота */
  natrLoading?: boolean;
  /** ТФ NATR для title колонок */
  natrTf: ScalpingNatrTimeframe;
  /** Текст пустого состояния */
  emptyMessage?: string;
  /** Текущий ключ сортировки */
  sortKey: ScalpingSortKey;
  /** Направление сортировки */
  sortDir: ScalpingSortDir;
  /** Смена сортировки */
  onSortChange: (sortKey: ScalpingSortKey, sortDir: ScalpingSortDir) => void;
  /** Ключ выделенной строки */
  selectedRowKey?: string | null;
  /** Клик по строке */
  onRowClick: (row: ScalpingRow) => void;
  /** Ключ строки */
  rowKey: (row: ScalpingRow) => string;
  /** Колонка избранного */
  showFavoriteColumn?: boolean;
  /** Множество ключей избранного */
  favoriteSet?: Set<string>;
  /** Переключение избранного */
  onToggleFavorite?: (row: ScalpingRow) => void;
  /** Колонка биржи (иконка) */
  showVenueColumn?: boolean;
  /** Колонка даты листинга */
  showListingDateColumn?: boolean;
  /** Колонка MetaScalp */
  showMetaScalpColumn?: boolean;
  /** Значения линковок MetaScalp по ключу строки */
  metaScalpBindings?: Record<string, string>;
  /** Изменение линковки */
  onMetaScalpBindingChange?: (rowKey: string, value: string) => void;
  /** Отправка в MetaScalp */
  onMetaScalpSubmit?: (row: ScalpingRow, rowKey: string) => void;
  /** Макс. длина поля MetaScalp */
  metaScalpInputMaxLen?: number;
  /** Virtual scroll тела таблицы (для длинных списков скринера) */
  virtualized?: boolean;
}

interface ScalpingTableColumns {
  /** Колонка избранного */
  showFavoriteColumn: boolean;
  /** Колонка биржи */
  showVenueColumn: boolean;
  /** Колонка даты листинга */
  showListingDateColumn: boolean;
  /** Колонка MetaScalp */
  showMetaScalpColumn: boolean;
}

/**
 * CSS grid template под набор колонок (общий для шапки и строк virtual scroll).
 */
function buildGridTemplate(cols: ScalpingTableColumns): string {
  const parts: string[] = [];
  if (cols.showFavoriteColumn) parts.push('28px');
  if (cols.showVenueColumn) parts.push('40px');
  parts.push('minmax(0, 1.4fr)'); // тикер
  parts.push('minmax(0, 1fr)'); // цена
  parts.push('minmax(0, 1fr)'); // бид
  parts.push('minmax(0, 1fr)'); // аск
  parts.push('minmax(0, 0.9fr)'); // спред
  parts.push('minmax(0, 0.9fr)'); // NATR
  parts.push('minmax(0, 1fr)'); // оборот
  parts.push('minmax(0, 0.9fr)'); // сделки
  parts.push('minmax(0, 0.9fr)'); // % 24ч
  parts.push('minmax(0, 1fr)'); // объём
  if (cols.showListingDateColumn) parts.push('minmax(0, 1.1fr)');
  parts.push('minmax(0, 1fr)'); // ОИ
  if (cols.showMetaScalpColumn) parts.push('minmax(100px, 1.2fr)');
  return parts.join(' ');
}

interface ScalpingVirtualRowProps extends ScalpingTableColumns {
  /** Строки списка */
  rows: ScalpingRow[];
  /** Загрузка NATR */
  natrLoading: boolean;
  /** Ключ выделенной строки */
  selectedRowKey: string | null;
  /** Клик по строке */
  onRowClick: (row: ScalpingRow) => void;
  /** Ключ строки */
  rowKey: (row: ScalpingRow) => string;
  /** Избранное */
  favoriteSet?: Set<string>;
  /** Переключение избранного */
  onToggleFavorite?: (row: ScalpingRow) => void;
  /** Линковки MetaScalp */
  metaScalpBindings?: Record<string, string>;
  /** Изменение линковки */
  onMetaScalpBindingChange?: (rowKey: string, value: string) => void;
  /** Отправка в MetaScalp */
  onMetaScalpSubmit?: (row: ScalpingRow, rowKey: string) => void;
  /** Макс. длина MetaScalp */
  metaScalpInputMaxLen: number;
  /** Grid template */
  gridTemplate: string;
}

/**
 * Ячейки одной строки (table или virtual grid).
 */
function ScalpingTickersRowCells(props: {
  row: ScalpingRow;
  rowId: string;
  favorite: boolean;
  natrLoading: boolean;
  showFavoriteColumn: boolean;
  showVenueColumn: boolean;
  showListingDateColumn: boolean;
  showMetaScalpColumn: boolean;
  onToggleFavorite?: (row: ScalpingRow) => void;
  metaScalpBindings?: Record<string, string>;
  onMetaScalpBindingChange?: (rowKey: string, value: string) => void;
  onMetaScalpSubmit?: (row: ScalpingRow, rowKey: string) => void;
  metaScalpInputMaxLen: number;
  /** Режим: ячейки table vs div-grid */
  as: 'table' | 'grid';
}) {
  const {
    row,
    rowId,
    favorite,
    natrLoading,
    showFavoriteColumn,
    showVenueColumn,
    showListingDateColumn,
    showMetaScalpColumn,
    onToggleFavorite,
    metaScalpBindings,
    onMetaScalpBindingChange,
    onMetaScalpSubmit,
    metaScalpInputMaxLen,
    as,
  } = props;

  const Cell = as === 'table' ? TableCell : 'div';
  const cellBase = as === 'table' ? undefined : 'min-w-0 px-1 text-[11px] flex items-center whitespace-nowrap overflow-hidden';

  return (
    <>
      {showFavoriteColumn && (
        <Cell className={cn(as === 'table' ? 'p-0.5 w-7' : cn(cellBase, 'p-0.5 justify-center'))}>
          <button
            type="button"
            className="inline-flex p-1 rounded hover:bg-accent"
            title={favorite ? 'Убрать из избранного' : 'В избранное'}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite?.(row);
            }}
          >
            <Star className={cn('size-4 text-foreground', favorite && 'fill-amber-400 text-amber-500')} />
          </button>
        </Cell>
      )}
      {showVenueColumn && (
        <Cell className={cn(as === 'table' ? 'p-0.5 w-10' : cn(cellBase, 'p-0.5'))}>
          <ScalpingVenueOptionLabel
            imgKey={EXCHANGES.find((e) => e.id === row.exchange)?.imgKey ?? 'MEXC'}
            name=""
            market={row.market}
            showName={false}
          />
        </Cell>
      )}
      <Cell
        className={cn(as === 'table' ? 'min-w-0 max-w-[7.5rem] font-mono truncate' : cn(cellBase, 'font-mono'), 'truncate')}
        title={row.symbol}
      >
        {row.symbol}
      </Cell>
      <Cell
        className={cn(as === 'table' ? 'min-w-0 text-right tabular-nums font-mono' : cn(cellBase, 'justify-end tabular-nums font-mono'))}
      >
        {row.lastPriceDisplay || '—'}
      </Cell>
      <Cell
        className={cn(as === 'table' ? 'min-w-0 text-right tabular-nums font-mono' : cn(cellBase, 'justify-end tabular-nums font-mono'))}
      >
        {row.bidDisplay || '—'}
      </Cell>
      <Cell
        className={cn(as === 'table' ? 'min-w-0 text-right tabular-nums font-mono' : cn(cellBase, 'justify-end tabular-nums font-mono'))}
      >
        {row.askDisplay || '—'}
      </Cell>
      <Cell
        className={cn(as === 'table' ? 'min-w-0 text-right tabular-nums font-mono' : cn(cellBase, 'justify-end tabular-nums font-mono'))}
      >
        {formatSpreadCell(row.spreadBps)}
      </Cell>
      <Cell
        className={cn(as === 'table' ? 'min-w-0 text-right tabular-nums font-mono' : cn(cellBase, 'justify-end tabular-nums font-mono'))}
      >
        {formatNatrPercentCell(row.natrPercent, natrLoading)}
      </Cell>
      <Cell className={cn(as === 'table' ? 'min-w-0 text-right tabular-nums' : cn(cellBase, 'justify-end tabular-nums'))}>
        {formatWindowTurnoverCell(row.windowTurnoverUsdt, natrLoading)}
      </Cell>
      <Cell className={cn(as === 'table' ? 'min-w-0 text-right tabular-nums' : cn(cellBase, 'justify-end tabular-nums'))}>
        {formatWindowTradeCountCell(row.windowTradeCount, natrLoading, row.windowTradeCountCapped)}
      </Cell>
      <Cell
        className={cn(
          as === 'table' ? 'min-w-0 text-right tabular-nums font-medium' : cn(cellBase, 'justify-end tabular-nums font-medium'),
          row.changePercent > 0 ? 'text-success' : 'text-destructive',
        )}
      >{`${row.changePercent.toFixed(2)}%`}</Cell>
      <Cell className={cn(as === 'table' ? 'min-w-0 text-right tabular-nums' : cn(cellBase, 'justify-end tabular-nums'))}>
        {formatCompactNotionalUsdt(row.volume24hUsdt)}
      </Cell>
      {showListingDateColumn && (
        <Cell
          className={cn(
            as === 'table'
              ? 'min-w-0 text-right tabular-nums font-mono text-xs whitespace-nowrap'
              : cn(cellBase, 'justify-end tabular-nums font-mono text-xs'),
          )}
        >
          {supportsScalpingListingDate(row.exchange, row.market) ? formatListingDateCell(row.listingDateMs) : '—'}
        </Cell>
      )}
      <Cell
        className={cn(as === 'table' ? 'min-w-0 text-right tabular-nums font-mono' : cn(cellBase, 'justify-end tabular-nums font-mono'))}
      >
        {formatCompactOptionalNotional(row.openInterest)}
      </Cell>
      {showMetaScalpColumn && (
        <Cell
          className={cn(as === 'table' ? 'min-w-[100px] p-0.5' : cn(cellBase, 'min-w-[100px] p-0.5'))}
          onClick={(event: React.MouseEvent) => {
            event.stopPropagation();
          }}
        >
          <div className="relative w-full">
            <Input
              value={metaScalpBindings?.[rowId] ?? ''}
              placeholder="Линковка"
              className="h-7 pr-7 pl-1 text-[11px]"
              onChange={(event) => {
                const nextValue = event.target.value.slice(0, metaScalpInputMaxLen);
                onMetaScalpBindingChange?.(rowId, nextValue);
              }}
            />
            <button
              type="button"
              title="Отправить в MetaScalp"
              className="absolute right-0 top-0 inline-flex h-7 w-7 items-center justify-center rounded-r-md text-foreground transition-colors hover:bg-accent"
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onMetaScalpSubmit?.(row, rowId);
              }}
            >
              <SendHorizontal className="size-3.5" />
            </button>
          </div>
        </Cell>
      )}
    </>
  );
}

/**
 * Строка virtual list для react-window.
 */
function ScalpingVirtualRow({
  index,
  style,
  ariaAttributes,
  rows,
  natrLoading,
  selectedRowKey,
  onRowClick,
  rowKey,
  showFavoriteColumn,
  showVenueColumn,
  showListingDateColumn,
  showMetaScalpColumn,
  favoriteSet,
  onToggleFavorite,
  metaScalpBindings,
  onMetaScalpBindingChange,
  onMetaScalpSubmit,
  metaScalpInputMaxLen,
  gridTemplate,
}: RowComponentProps<ScalpingVirtualRowProps>) {
  const row = rows[index];
  if (!row) return null;
  const k = rowKey(row);
  const fav = favoriteSet?.has(k) ?? false;
  const sel = selectedRowKey === k;

  return (
    <div
      {...ariaAttributes}
      style={{ ...style, gridTemplateColumns: gridTemplate }}
      className={cn(
        'grid w-full items-center border-b border-[color:var(--table-row-border-color)] cursor-pointer hover:bg-accent/40',
        sel && 'bg-accent/40',
      )}
      onClick={() => onRowClick(row)}
    >
      <ScalpingTickersRowCells
        as="grid"
        row={row}
        rowId={k}
        favorite={fav}
        natrLoading={natrLoading}
        showFavoriteColumn={showFavoriteColumn}
        showVenueColumn={showVenueColumn}
        showListingDateColumn={showListingDateColumn}
        showMetaScalpColumn={showMetaScalpColumn}
        onToggleFavorite={onToggleFavorite}
        metaScalpBindings={metaScalpBindings}
        onMetaScalpBindingChange={onMetaScalpBindingChange}
        onMetaScalpSubmit={onMetaScalpSubmit}
        metaScalpInputMaxLen={metaScalpInputMaxLen}
      />
    </div>
  );
}

/**
 * Таблица тикеров скальпинга/скринера: колонки, сортировка по заголовкам.
 */
export const ScalpingTickersTable: React.FC<ScalpingTickersTableProps> = ({
  rows,
  isLoading = false,
  natrLoading = false,
  natrTf,
  emptyMessage = 'Нет данных.',
  sortKey,
  sortDir,
  onSortChange,
  selectedRowKey = null,
  onRowClick,
  rowKey,
  showFavoriteColumn = false,
  favoriteSet,
  onToggleFavorite,
  showVenueColumn = false,
  showListingDateColumn = false,
  showMetaScalpColumn = false,
  metaScalpBindings,
  onMetaScalpBindingChange,
  onMetaScalpSubmit,
  metaScalpInputMaxLen = 64,
  virtualized = false,
}) => {
  const colSpan = useMemo(() => {
    let n = 11;
    if (showFavoriteColumn) n += 1;
    if (showVenueColumn) n += 1;
    if (showListingDateColumn) n += 1;
    if (showMetaScalpColumn) n += 1;
    return n;
  }, [showFavoriteColumn, showVenueColumn, showListingDateColumn, showMetaScalpColumn]);

  const gridTemplate = useMemo(
    () =>
      buildGridTemplate({
        showFavoriteColumn,
        showVenueColumn,
        showListingDateColumn,
        showMetaScalpColumn,
      }),
    [showFavoriteColumn, showVenueColumn, showListingDateColumn, showMetaScalpColumn],
  );

  const virtualRowProps = useMemo(
    (): ScalpingVirtualRowProps => ({
      rows,
      natrLoading,
      selectedRowKey,
      onRowClick,
      rowKey,
      showFavoriteColumn,
      showVenueColumn,
      showListingDateColumn,
      showMetaScalpColumn,
      favoriteSet,
      onToggleFavorite,
      metaScalpBindings,
      onMetaScalpBindingChange,
      onMetaScalpSubmit,
      metaScalpInputMaxLen,
      gridTemplate,
    }),
    [
      rows,
      natrLoading,
      selectedRowKey,
      onRowClick,
      rowKey,
      showFavoriteColumn,
      showVenueColumn,
      showListingDateColumn,
      showMetaScalpColumn,
      favoriteSet,
      onToggleFavorite,
      metaScalpBindings,
      onMetaScalpBindingChange,
      onMetaScalpSubmit,
      metaScalpInputMaxLen,
      gridTemplate,
    ],
  );

  const onHeaderClick = (key: ScalpingSortKey) => {
    const next = nextScalpingSortState(sortKey, sortDir, key);
    onSortChange(next.sortKey, next.sortDir);
  };

  const headerBtn = (key: ScalpingSortKey, label: string) => {
    const active = sortKey === key;
    return (
      <button
        type="button"
        className={cn(
          'inline-flex cursor-pointer items-center gap-0.5 font-medium text-foreground',
          active && 'font-semibold',
        )}
        onClick={() => onHeaderClick(key)}
      >
        {label}
        {active && (sortDir === 'asc' ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />)}
      </button>
    );
  };

  const headerCells = (
    <>
      {showFavoriteColumn && <div className="w-7 p-0.5" />}
      {showVenueColumn && <div className="w-10 p-0.5" />}
      <div className="min-w-0 px-1 text-left text-[12px] font-medium text-text-secondary h-6 flex items-center">
        {headerBtn('symbol', 'Тикер')}
      </div>
      <div className="min-w-0 px-1 text-[12px] font-medium text-text-secondary h-6 flex items-center justify-end">
        {headerBtn('lastPrice', 'Цена')}
      </div>
      <div className="min-w-0 px-1 text-[12px] font-medium text-text-secondary h-6 flex items-center justify-end">
        {headerBtn('bid', 'Бид')}
      </div>
      <div className="min-w-0 px-1 text-[12px] font-medium text-text-secondary h-6 flex items-center justify-end">
        {headerBtn('ask', 'Аск')}
      </div>
      <div className="min-w-0 px-1 text-[12px] font-medium text-text-secondary h-6 flex items-center justify-end">
        {headerBtn('spreadBps', 'Спред')}
      </div>
      <div
        className="min-w-0 px-1 text-[12px] font-medium text-text-secondary h-6 flex items-center justify-end whitespace-nowrap"
        title={`NATR %: среднее True Range за 10 свечей ${natrTf} / close × 100`}
      >
        {headerBtn('natrPercent', 'NATR %')}
      </div>
      <div
        className="min-w-0 px-1 text-[12px] font-medium text-text-secondary h-6 flex items-center justify-end whitespace-nowrap"
        title={`Оборот $ за 10 свечей ${natrTf} (те же свечи, что NATR)`}
      >
        {headerBtn('windowTurnoverUsdt', 'Оборот $')}
      </div>
      <div
        className="min-w-0 px-1 text-[12px] font-medium text-text-secondary h-6 flex items-center justify-end whitespace-nowrap"
        title={`Число сделок за 10 свечей ${natrTf} (при 1m = 10 минут)`}
      >
        {headerBtn('windowTradeCount', 'Сделки')}
      </div>
      <div className="min-w-0 px-1 text-[12px] font-medium text-text-secondary h-6 flex items-center justify-end">
        {headerBtn('changePercent', '% 24ч')}
      </div>
      <div
        className="min-w-0 px-1 text-[12px] font-medium text-text-secondary h-6 flex items-center justify-end"
        title="Объём за 24ч в USD (котируемая валюта, не в монетах)"
      >
        {headerBtn('volume24hUsdt', 'Объём $')}
      </div>
      {showListingDateColumn && (
        <div
          className="min-w-0 px-1 text-[12px] font-medium text-text-secondary h-6 flex items-center justify-end whitespace-nowrap"
          title="KuCoin: firstOpenDate; MEXC фьючи: ct; MEXC спот: firstOpenTime; Hyperliquid HIP-3: lastGrowthModeChangeTime"
        >
          {headerBtn('listingDateMs', 'Дата листинга')}
        </div>
      )}
      <div
        className="min-w-0 px-1 text-[12px] font-medium text-text-secondary h-6 flex items-center justify-end whitespace-nowrap"
        title="Открытый интерес в USD (номинал, не в монетах)"
      >
        {headerBtn('openInterest', 'ОИ $')}
      </div>
      {showMetaScalpColumn && (
        <div className="min-w-0 px-1 text-[12px] font-medium text-text-secondary h-6 flex items-center justify-center whitespace-nowrap">
          MetaScalp
        </div>
      )}
    </>
  );

  if (virtualized) {
    const statusMessage = isLoading ? 'Загрузка…' : rows.length === 0 ? emptyMessage : null;

    return (
      <div className="flex h-full min-h-0 w-full min-w-0 flex-col text-[11px]">
        <div
          className="grid w-full shrink-0 border-b border-[color:var(--table-row-border-color)] bg-background"
          style={{ gridTemplateColumns: gridTemplate }}
        >
          {headerCells}
        </div>
        {statusMessage ? (
          <div className="flex flex-1 items-center justify-center px-2 py-8 text-center text-sm text-foreground">{statusMessage}</div>
        ) : (
          <div className="relative min-h-0 flex-1">
            <List
              className="absolute inset-0"
              rowComponent={ScalpingVirtualRow}
              rowCount={rows.length}
              rowHeight={VIRTUAL_ROW_HEIGHT_PX}
              rowProps={virtualRowProps}
              overscanCount={8}
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <Table className="border-0 w-full min-w-0 text-[11px] [&_tr]:border-0 [&_th]:px-1 [&_td]:px-1" wrapperClassName="min-w-0">
      <TableHeader className="[&_tr]:border-0">
        <TableRow className="border-0">
          {showFavoriteColumn && <TableHead className="w-7 p-0.5" />}
          {showVenueColumn && <TableHead className="w-10 p-0.5" />}
          <TableHead className="min-w-0">{headerBtn('symbol', 'Тикер')}</TableHead>
          <TableHead className="text-xs text-right min-w-0">{headerBtn('lastPrice', 'Цена')}</TableHead>
          <TableHead className="text-xs text-right min-w-0">{headerBtn('bid', 'Бид')}</TableHead>
          <TableHead className="text-xs text-right min-w-0">{headerBtn('ask', 'Аск')}</TableHead>
          <TableHead className="text-xs text-right min-w-0">{headerBtn('spreadBps', 'Спред')}</TableHead>
          <TableHead
            className="text-xs text-right min-w-0 whitespace-nowrap"
            title={`NATR %: среднее True Range за 10 свечей ${natrTf} / close × 100`}
          >
            {headerBtn('natrPercent', 'NATR %')}
          </TableHead>
          <TableHead
            className="text-xs text-right min-w-0 whitespace-nowrap"
            title={`Оборот $ за 10 свечей ${natrTf} (те же свечи, что NATR)`}
          >
            {headerBtn('windowTurnoverUsdt', 'Оборот $')}
          </TableHead>
          <TableHead
            className="text-xs text-right min-w-0 whitespace-nowrap"
            title={`Число сделок за 10 свечей ${natrTf} (при 1m = 10 минут)`}
          >
            {headerBtn('windowTradeCount', 'Сделки')}
          </TableHead>
          <TableHead className="text-xs text-right min-w-0">{headerBtn('changePercent', '% 24ч')}</TableHead>
          <TableHead className="text-xs text-right min-w-0" title="Объём за 24ч в USD (котируемая валюта, не в монетах)">
            {headerBtn('volume24hUsdt', 'Объём $')}
          </TableHead>
          {showListingDateColumn && (
            <TableHead
              className="text-xs text-right min-w-0 whitespace-nowrap"
              title="KuCoin: firstOpenDate; MEXC фьючи: ct; MEXC спот: firstOpenTime; Hyperliquid HIP-3: lastGrowthModeChangeTime"
            >
              {headerBtn('listingDateMs', 'Дата листинга')}
            </TableHead>
          )}
          <TableHead className="text-xs text-right min-w-0 whitespace-nowrap" title="Открытый интерес в USD (номинал, не в монетах)">
            {headerBtn('openInterest', 'ОИ $')}
          </TableHead>
          {showMetaScalpColumn && <TableHead className="text-xs text-center min-w-0 whitespace-nowrap">MetaScalp</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {isLoading ? (
          <TableRow>
            <TableCell colSpan={colSpan} className="text-center text-foreground text-sm py-8">
              Загрузка…
            </TableCell>
          </TableRow>
        ) : rows.length === 0 ? (
          <TableRow>
            <TableCell colSpan={colSpan} className="text-center text-foreground text-sm py-8">
              {emptyMessage}
            </TableCell>
          </TableRow>
        ) : (
          rows.map((row) => {
            const k = rowKey(row);
            const fav = favoriteSet?.has(k) ?? false;
            const sel = selectedRowKey === k;
            return (
              <TableRow key={k} className={cn('cursor-pointer', sel && 'bg-accent/40')} onClick={() => onRowClick(row)}>
                <ScalpingTickersRowCells
                  as="table"
                  row={row}
                  rowId={k}
                  favorite={fav}
                  natrLoading={natrLoading}
                  showFavoriteColumn={showFavoriteColumn}
                  showVenueColumn={showVenueColumn}
                  showListingDateColumn={showListingDateColumn}
                  showMetaScalpColumn={showMetaScalpColumn}
                  onToggleFavorite={onToggleFavorite}
                  metaScalpBindings={metaScalpBindings}
                  onMetaScalpBindingChange={onMetaScalpBindingChange}
                  onMetaScalpSubmit={onMetaScalpSubmit}
                  metaScalpInputMaxLen={metaScalpInputMaxLen}
                />
              </TableRow>
            );
          })
        )}
      </TableBody>
    </Table>
  );
};
