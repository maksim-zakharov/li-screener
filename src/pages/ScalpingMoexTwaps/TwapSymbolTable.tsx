// @ts-nocheck
import React, { memo, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronUp, Filter, PanelLeftClose, Search } from 'lucide-react';
import { List, type RowComponentProps } from 'react-window';
import { formatVolume24h } from '../../CryptoArbs/cryptoArbsFormatters';
import { Button } from '@max89701/react-bybit-uikit/button';
import { Input } from '@max89701/react-bybit-uikit/input';
import { Spinner } from '@max89701/react-bybit-uikit/spinner';
import { Tabs } from '@max89701/react-bybit-uikit/tabs';
import { Table, TableHead, TableHeader, TableRow } from '@max89701/react-bybit-uikit/table';
import {
  UnderlineTabsList,
  UnderlineTabsTrigger,
  underlineTabsListClassName,
} from '@max89701/react-bybit-uikit/underline-tabs';
import { cn } from '../../lib/utils';
import type { CexTwapSymbolListRow } from './cex-twap-symbol-list';
import type { CexTwapSymbolSortDir, CexTwapSymbolSortKey, CexTwapSymbolSortState } from './cex-twap-symbol-sort';
import { formatChangePercent, formatTurnoverUsdtTitle } from './futures-day-stats';
import { filterTwapSymbolRowsByQuery } from './cex-twap-symbol-list';
import { formatTwapListPrice } from './twap-list-canvas-draw';

/** Пункт переключателя futures/spot в карточке списка. */
export interface TwapSymbolMarketTabItem {
  /** Значение таба. */
  value: string;
  /** Подпись. */
  label: string;
}

/** Underline-табы рынка (futures/spot) над поиском. */
export interface TwapSymbolMarketTabs {
  /** Текущий рынок. */
  value: string;
  /** Смена рынка. */
  onValueChange: (value: string) => void;
  /** Пункты (обычно futures + spot). */
  items: readonly TwapSymbolMarketTabItem[];
}

/** Тикер + TWAP + sizes (+ опционально цена, 24ч % и оборот). */
const GRID_TEMPLATE_FULL = 'minmax(0,1fr) 3rem 3.5rem 4.5rem 4rem 4.25rem';
const GRID_TEMPLATE_COMPACT = 'minmax(0,1fr) 3.5rem 4rem';
/** Высота строки как у TableRow из кита. */
const ROW_HEIGHT_PX = 27;
const BODY_CELL = 'px-2 py-1 text-[12px]';

/** Пропсы строки виртуального списка тикеров TWAP. */
interface TwapSymbolRowData {
  /** Уже отсортированные строки. */
  rows: readonly CexTwapSymbolListRow[];
  /** Выбранный тикер. */
  selectedSymbol: string;
  /** Выбор тикера. */
  onSelect: (symbol: string) => void;
  /** Показывать колонки 24ч % и оборот. */
  showMarketStats: boolean;
  /** CSS grid-template-columns. */
  gridTemplate: string;
}

/** Пропсы таблицы тикеров слева на страницах Aster/Binance/MOEX TWAP. */
export interface TwapSymbolTableProps {
  /** Уже отсортированные строки. */
  rows: readonly CexTwapSymbolListRow[];
  /** Выбранный тикер. */
  selectedSymbol: string;
  /** Выбор тикера. */
  onSelect: (symbol: string) => void;
  /** Текущая сортировка. */
  sort: CexTwapSymbolSortState;
  /** Клик по заголовку колонки. */
  onSortColumn: (key: CexTwapSymbolSortKey) => void;
  /**
   * Колонки 24ч % и оборот (для CEX).
   * На MOEX обычно false — статистики нет.
   */
  showMarketStats?: boolean;
  /** Открыть диалог фильтров (если задан — кнопка справа от поиска). */
  onOpenFilters?: () => void;
  /** Есть ли активные фильтры (подсветка кнопки). */
  filtersActive?: boolean;
  /** Первая загрузка списка — спиннер вместо пустого состояния. */
  loading?: boolean;
  /** Underline-табы futures/spot в карточке (не в заголовке страницы). */
  marketTabs?: TwapSymbolMarketTabs;
  /** Скрыть левый список (кнопка у поиска). */
  onHideList?: () => void;
}

/**
 * Левый список тикеров: Table из UI-кита + virtual list строк.
 * Заголовки кликабельны: desc → asc → сброс на название.
 */
export const TwapSymbolTable = memo(function TwapSymbolTable({
  rows,
  selectedSymbol,
  onSelect,
  sort,
  onSortColumn,
  showMarketStats = true,
  onOpenFilters,
  filtersActive = false,
  loading = false,
  marketTabs,
  onHideList,
}: TwapSymbolTableProps) {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState('');
  const gridTemplate = showMarketStats ? GRID_TEMPLATE_FULL : GRID_TEMPLATE_COMPACT;
  const visibleRows = useMemo(
    () => filterTwapSymbolRowsByQuery(rows, searchQuery),
    [rows, searchQuery],
  );
  const rowProps = useMemo<TwapSymbolRowData>(
    () => ({ rows: visibleRows, selectedSymbol, onSelect, showMarketStats, gridTemplate }),
    [visibleRows, selectedSymbol, onSelect, showMarketStats, gridTemplate],
  );

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      {marketTabs && marketTabs.items.length > 0 ? (
        <Tabs
          value={marketTabs.value}
          onValueChange={marketTabs.onValueChange}
          className="shrink-0 gap-0 border-b border-border px-1.5"
        >
          <UnderlineTabsList className={cn(underlineTabsListClassName, 'w-full justify-stretch gap-0')}>
            {marketTabs.items.map((item) => (
              <UnderlineTabsTrigger
                key={item.value}
                value={item.value}
                className="flex-1 justify-center"
              >
                {item.label}
              </UnderlineTabsTrigger>
            ))}
          </UnderlineTabsList>
        </Tabs>
      ) : null}
      <div className="flex shrink-0 items-center gap-1.5 p-1.5">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder={t('scalpingCexTwaps.searchPlaceholder')}
            aria-label={t('scalpingCexTwaps.searchPlaceholder')}
            className="h-8 pl-8"
          />
        </div>
        {onOpenFilters ? (
          <Button
            type="button"
            variant="icon"
            size="icon-sm"
            className="shrink-0"
            aria-pressed={filtersActive}
            title={t('scalpingMoexTwaps.filters')}
            aria-label={t('scalpingMoexTwaps.filters')}
            onClick={onOpenFilters}
          >
            <Filter />
          </Button>
        ) : null}
        {onHideList ? (
          <Button
            type="button"
            variant="icon"
            size="icon-sm"
            className="shrink-0"
            title={t('scalpingCexTwaps.hideList')}
            aria-label={t('scalpingCexTwaps.hideList')}
            onClick={onHideList}
          >
            <PanelLeftClose />
          </Button>
        ) : null}
      </div>
      <Table wrapperClassName="w-full shrink-0" className="w-full min-w-0 table-fixed">
        <TableHeader className="sticky top-0 z-10 bg-card">
          <TableRow className="hover:bg-transparent data-[state=selected]:bg-transparent">
            <TableHead className="p-0">
              <SortHeader
                className="justify-start px-2"
                label={t('scalpingCexTwaps.colSymbol')}
                columnKey="symbol"
                sort={sort}
                onSortColumn={onSortColumn}
              />
            </TableHead>
            <TableHead className="w-14 p-0 text-right">
              <SortHeader
                className="justify-end px-2"
                label={t('scalpingCexTwaps.colTwap')}
                title={t('scalpingCexTwaps.colTwapTitle')}
                columnKey="twapCount"
                sort={sort}
                onSortColumn={onSortColumn}
              />
            </TableHead>
            <TableHead className="w-14 p-0 text-right">
              <SortHeader
                className="justify-end px-2"
                label={t('scalpingCexTwaps.colSizes')}
                title={t('scalpingCexTwaps.colSizesTitle')}
                columnKey="sizeCount"
                sort={sort}
                onSortColumn={onSortColumn}
              />
            </TableHead>
            {showMarketStats ? (
              <>
                <TableHead className="w-[4.5rem] p-0 text-right">
                  <SortHeader
                    className="justify-end px-2"
                    label={t('scalpingCexTwaps.colLastPrice')}
                    title={t('scalpingCexTwaps.colLastPriceTitle')}
                    columnKey="lastPrice"
                    sort={sort}
                    onSortColumn={onSortColumn}
                  />
                </TableHead>
                <TableHead className="w-16 p-0 text-right">
                  <SortHeader
                    className="justify-end px-2"
                    label={t('scalpingCexTwaps.colChange')}
                    columnKey="changePercent"
                    sort={sort}
                    onSortColumn={onSortColumn}
                  />
                </TableHead>
                <TableHead className="w-[4.25rem] p-0 text-right">
                  <SortHeader
                    className="justify-end px-2"
                    label={t('scalpingCexTwaps.colTurnover')}
                    title={t('scalpingCexTwaps.colTurnoverTitle')}
                    columnKey="turnoverUsdt"
                    sort={sort}
                    onSortColumn={onSortColumn}
                  />
                </TableHead>
              </>
            ) : null}
          </TableRow>
        </TableHeader>
      </Table>
      <div className="relative min-h-0 flex-1">
        {loading && visibleRows.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <Spinner className="size-6 text-muted-foreground" />
          </div>
        ) : visibleRows.length === 0 ? (
          <div className="flex h-full items-center justify-center px-3 text-center text-xs text-muted-foreground">
            {t('scalpingCexTwaps.searchEmpty')}
          </div>
        ) : (
          <List
            className="absolute inset-0"
            rowComponent={TwapSymbolRow}
            rowCount={visibleRows.length}
            rowHeight={ROW_HEIGHT_PX}
            rowProps={rowProps}
            overscanCount={10}
          />
        )}
      </div>
    </div>
  );
});

/** Кликабельный заголовок колонки с индикатором направления. */
function SortHeader({
  label,
  title,
  columnKey,
  sort,
  onSortColumn,
  className,
}: {
  label: string;
  title?: string;
  columnKey: CexTwapSymbolSortKey;
  sort: CexTwapSymbolSortState;
  onSortColumn: (key: CexTwapSymbolSortKey) => void;
  className?: string;
}) {
  const active = sort.sortKey === columnKey;
  return (
    <button
      type="button"
      title={title}
      className={cn(
        'flex h-6 w-full min-w-0 cursor-pointer items-center gap-0.5 whitespace-nowrap text-[12px] font-medium hover:text-foreground',
        active ? 'text-foreground' : 'text-text-secondary',
        className,
      )}
      onClick={() => onSortColumn(columnKey)}
    >
      <span className="truncate">{label}</span>
      {active ? <SortDirIcon dir={sort.sortDir} /> : null}
    </button>
  );
}

function SortDirIcon({ dir }: { dir: CexTwapSymbolSortDir }) {
  if (dir === 'asc') return <ChevronUp className="size-3 shrink-0" aria-hidden />;
  return <ChevronDown className="size-3 shrink-0" aria-hidden />;
}

/** Цвет ячейки 24ч %: рост, падение или пусто. */
function changeClass(change: number | null): string {
  if (change == null) return 'text-muted-foreground';
  if (change > 0) return 'text-success';
  if (change < 0) return 'text-destructive';
  return 'text-foreground';
}

/** Строка виртуального списка. */
const TwapSymbolRow = memo(function TwapSymbolRow({
  index,
  style,
  ariaAttributes,
  rows,
  selectedSymbol,
  onSelect,
  showMarketStats,
  gridTemplate,
}: RowComponentProps<TwapSymbolRowData>) {
  const row = rows[index];
  if (!row) return null;

  const selected = row.symbol === selectedSymbol;
  const turnoverText = row.turnoverUsdt == null ? '—' : formatVolume24h(row.turnoverUsdt);

  return (
    <button
      {...ariaAttributes}
      type="button"
      role="row"
      data-state={selected ? 'selected' : undefined}
      style={{ ...style, gridTemplateColumns: gridTemplate }}
      className={cn(
        'grid w-full cursor-pointer items-center text-left',
        'h-[27px] border-b border-[color:var(--table-row-border-color)] transition-colors',
        'hover:bg-accent/40 data-[state=selected]:bg-accent/40',
      )}
      onClick={() => onSelect(row.symbol)}
    >
      <span className={cn(BODY_CELL, 'flex min-w-0 items-center gap-1')}>
        {row.live ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" aria-hidden /> : null}
        <span className="min-w-0 truncate">{row.symbol}</span>
      </span>
      <span className={cn(BODY_CELL, 'text-right tabular-nums text-foreground')}>{row.twapCount}</span>
      <span className={cn(BODY_CELL, 'text-right tabular-nums text-foreground')}>{row.sizeCount}</span>
      {showMarketStats ? (
        <>
          <span className={cn(BODY_CELL, 'text-right tabular-nums text-foreground')}>
            {row.lastPrice == null ? '—' : formatTwapListPrice(row.lastPrice)}
          </span>
          <span className={cn(BODY_CELL, 'text-right tabular-nums', changeClass(row.changePercent))}>
            {formatChangePercent(row.changePercent)}
          </span>
          <span
            className={cn(BODY_CELL, 'text-right tabular-nums text-foreground')}
            title={formatTurnoverUsdtTitle(row.turnoverUsdt)}
          >
            {turnoverText}
          </span>
        </>
      ) : null}
    </button>
  );
});
