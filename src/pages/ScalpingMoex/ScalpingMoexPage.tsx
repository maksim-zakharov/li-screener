// @ts-nocheck
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DataService } from '../../api/common/data.service';
import { useAppSelector } from '../../store';
import { useIsMobile } from '../../useIsMobile';
import { Button } from '@max89701/react-bybit-uikit/button';
import { Card } from '@max89701/react-bybit-uikit/card';
import { Checkbox } from '@max89701/react-bybit-uikit/checkbox';
import { GridSizeSelectorButton } from '../../components/GridSizeSelectorButton';
import { Input } from '@max89701/react-bybit-uikit/input';
import { MoexScalpingTickerPanel } from './MoexScalpingTickerPanel';
import {
  isCifraScalpingSymbol,
  searchScalpingMoexSecurities,
  toCifraScalpingSymbol,
  type ScalpingMoexSearchResult,
} from './cifra-securities-search';
import {
  loadMoexScalpingCompactMode,
  loadMoexScalpingGridSize,
  loadMoexScalpingShowPositions,
  resolveMoexScalpingBookPosition,
  saveMoexScalpingCompactMode,
  saveMoexScalpingGridSize,
  saveMoexScalpingShowPositions,
  type MoexScalpingGridSize,
} from './moex-scalping-positions';
import { useMoexScalpingDiaryPositions } from './use-moex-scalping-diary-positions';
import { useDataService } from '../../api/market-clients';

const WATCHLIST_STORAGE_KEY = 'scalping-moex-watchlist';
const SEARCH_DEBOUNCE_MS = 300;

/** Тикер в вотчлисте скальпинга MOEX. */
interface MoexScalpingWatchItem {
  /** Тикер */
  symbol: string;
  /** Описание (опционально) */
  description?: string;
}

/**
 * Загружает вотчлист из localStorage.
 */
function loadWatchlist(): MoexScalpingWatchItem[] {
  try {
    const raw = localStorage.getItem(WATCHLIST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];

    const result: MoexScalpingWatchItem[] = [];
    for (const item of parsed) {
      if (typeof item === 'string') {
        const symbol = item.trim();
        if (symbol) {
          result.push({ symbol });
        }
        continue;
      }
      if (!item || typeof item !== 'object') {
        continue;
      }
      const record = item as Record<string, unknown>;
      if (typeof record.symbol !== 'string') {
        continue;
      }
      const symbol = record.symbol.trim();
      if (!symbol) {
        continue;
      }
      const next: MoexScalpingWatchItem = { symbol };
      if (typeof record.description === 'string' && record.description.trim()) {
        next.description = record.description.trim();
      }
      result.push(next);
    }
    return result;
  } catch {
    return [];
  }
}

/**
 * Сохраняет вотчлист в localStorage.
 */
function saveWatchlist(items: MoexScalpingWatchItem[]): void {
  localStorage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(items));
}

/**
 * Страница скальпинга MOEX: вотчлист, стакан + сделки, детекция айсберг/алгос.
 */
export function ScalpingMoexPage() {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const dataService = useDataService();

  const [watchlist, setWatchlist] = useState<MoexScalpingWatchItem[]>(() => loadWatchlist());
  const [searchInput, setSearchInput] = useState('');
  const [searchResults, setSearchResults] = useState<ScalpingMoexSearchResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [showPositions, setShowPositions] = useState(() => loadMoexScalpingShowPositions());
  const [compactMode, setCompactMode] = useState(() => loadMoexScalpingCompactMode());
  const [gridSize, setGridSize] = useState<MoexScalpingGridSize>(() => loadMoexScalpingGridSize());
  const [page, setPage] = useState(0);
  const searchRequestIdRef = useRef(0);

  const watchSymbols = useMemo(() => watchlist.map((item) => item.symbol), [watchlist]);
  const positionsEnabled = showPositions && !compactMode;
  const { bySymbol: positionsBySymbol, isError: positionsError } = useMoexScalpingDiaryPositions(positionsEnabled, watchSymbols);

  const cellCount = Math.max(1, gridSize.rows * gridSize.cols);
  const pageCount = Math.max(1, Math.ceil(watchlist.length / cellCount) || 1);
  const pageItems = useMemo(() => {
    const start = page * cellCount;
    const slice = watchlist.slice(start, start + cellCount);
    const slots: Array<MoexScalpingWatchItem | null> = [...slice];
    while (slots.length < cellCount) {
      slots.push(null);
    }
    return slots;
  }, [watchlist, page, cellCount]);

  useEffect(() => {
    saveWatchlist(watchlist);
  }, [watchlist]);

  useEffect(() => {
    saveMoexScalpingShowPositions(showPositions);
  }, [showPositions]);

  useEffect(() => {
    saveMoexScalpingCompactMode(compactMode);
  }, [compactMode]);

  useEffect(() => {
    saveMoexScalpingGridSize(gridSize);
  }, [gridSize]);

  useEffect(() => {
    setPage((prev) => Math.min(prev, pageCount - 1));
  }, [pageCount]);

  useEffect(() => {
    const query = searchInput.trim();
    if (query.length < 1) {
      setSearchResults([]);
      setSearchLoading(false);
      return;
    }

    setSearchLoading(true);
    const requestId = ++searchRequestIdRef.current;
    const timer = window.setTimeout(() => {
      void searchScalpingMoexSecurities(query)
        .then((rows) => {
          if (requestId !== searchRequestIdRef.current) return;
          setSearchResults(rows);
        })
        .catch(() => {
          if (requestId !== searchRequestIdRef.current) return;
          setSearchResults([]);
        })
        .finally(() => {
          if (requestId !== searchRequestIdRef.current) return;
          setSearchLoading(false);
        });
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [searchInput]);

  const addTicker = (security: ScalpingMoexSearchResult) => {
    const symbol = (security.watchSymbol || security.symbol).trim();
    if (!symbol) return;
    setWatchlist((prev) => {
      if (prev.some((item) => item.symbol.toUpperCase() === symbol.toUpperCase())) {
        return prev;
      }
      return [...prev, { symbol, description: security.description || security.shortname }];
    });
    setSearchInput('');
    setSearchResults([]);
  };

  const addTickerFromInput = () => {
    const raw = searchInput.trim();
    if (!raw) return;
    if (isCifraScalpingSymbol(raw) || raw.toUpperCase().startsWith('CIFRA:')) {
      const symbol = toCifraScalpingSymbol(raw);
      if (!symbol) return;
      const fromSearch = searchResults.find(
        (row) =>
          row.watchSymbol.toUpperCase() === symbol.toUpperCase() ||
          row.symbol.toUpperCase() === symbol.replace(/^CIFRA:/i, '').toUpperCase(),
      );
      if (fromSearch) {
        addTicker(fromSearch);
        return;
      }
      setWatchlist((prev) => {
        if (prev.some((item) => item.symbol.toUpperCase() === symbol.toUpperCase())) {
          return prev;
        }
        return [...prev, { symbol }];
      });
      setSearchInput('');
      setSearchResults([]);
      return;
    }
    const symbol = raw
      .replace(/^MOEX:/i, '')
      .trim()
      .toUpperCase();
    if (!symbol) return;
    const fromSearch = searchResults.find((row) => row.watchSymbol.toUpperCase() === symbol || row.symbol.toUpperCase() === symbol);
    if (fromSearch) {
      addTicker(fromSearch);
      return;
    }
    setWatchlist((prev) => {
      if (prev.some((item) => item.symbol.toUpperCase() === symbol)) {
        return prev;
      }
      return [...prev, { symbol }];
    });
    setSearchInput('');
    setSearchResults([]);
  };

  const removeTicker = (symbol: string) => {
    setWatchlist((prev) => prev.filter((item) => item.symbol !== symbol));
  };

  const handleGridSizeChange = (size: MoexScalpingGridSize) => {
    setGridSize(size);
    setPage(0);
  };

  if (isMobile) {
    return <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">{t('scalpingMoex.desktopOnly')}</div>;
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-1 pt-1">
      <Card className="shrink-0 gap-0 rounded-none border-0 py-0 shadow-none">
        <div className="flex flex-wrap items-end gap-2 px-3 py-2">
          <div className="relative min-w-[16rem] flex-1">
            <label className="mb-1 block text-xs text-muted-foreground" htmlFor="scalping-moex-search">
              {t('scalpingMoex.searchLabel')}
            </label>
            <Input
              id="scalping-moex-search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addTickerFromInput();
                }
              }}
              placeholder={t('scalpingMoex.searchPlaceholder')}
              autoComplete="off"
            />
            {(searchLoading || searchResults.length > 0) && searchInput.trim().length > 0 && (
              <div className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded border bg-popover shadow-md">
                {searchLoading && <div className="px-3 py-2 text-xs text-muted-foreground">{t('scalpingMoex.searching')}</div>}
                {!searchLoading &&
                  searchResults.map((row) => (
                    <button
                      key={`${row.source}-${row.watchSymbol}`}
                      type="button"
                      className="flex w-full flex-col gap-0.5 px-3 py-2 text-left text-sm hover:bg-accent"
                      onClick={() => addTicker(row)}
                    >
                      <span className="flex items-center gap-2 font-medium">
                        <span>{row.watchSymbol}</span>
                        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">
                          {row.source === 'cifra' ? t('scalpingMoex.sourceCifra') : t('scalpingMoex.sourceMoex')}
                        </span>
                      </span>
                      <span className="truncate text-xs text-muted-foreground">
                        {row.description}
                        {row.type ? ` · ${row.type}` : ''}
                      </span>
                    </button>
                  ))}
                {!searchLoading && searchResults.length === 0 && (
                  <div className="px-3 py-2 text-xs text-muted-foreground">{t('scalpingMoex.noResults')}</div>
                )}
              </div>
            )}
          </div>
          <Button type="button" onClick={addTickerFromInput}>
            {t('scalpingMoex.add')}
          </Button>
          <label
            htmlFor="scalping-moex-compact-mode"
            className="mb-0.5 flex cursor-pointer items-center gap-2 whitespace-nowrap text-sm text-foreground"
          >
            <Checkbox id="scalping-moex-compact-mode" checked={compactMode} onCheckedChange={(value) => setCompactMode(value === true)} />
            <span>{t('scalpingMoex.compactMode')}</span>
          </label>
          {!compactMode ? (
            <label
              htmlFor="scalping-moex-show-positions"
              className="mb-0.5 flex cursor-pointer items-center gap-2 whitespace-nowrap text-sm text-foreground"
            >
              <Checkbox
                id="scalping-moex-show-positions"
                checked={showPositions}
                onCheckedChange={(value) => setShowPositions(value === true)}
              />
              <span>{t('scalpingMoex.showPositions')}</span>
            </label>
          ) : null}
          {pageCount > 1 ? (
            <div className="mb-0.5 flex items-center gap-0.5">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                disabled={page <= 0}
                aria-label={t('scalpingMoex.gridPrevPage')}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="min-w-[3rem] text-center text-xs tabular-nums text-muted-foreground">
                {page + 1}/{pageCount}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                disabled={page >= pageCount - 1}
                aria-label={t('scalpingMoex.gridNextPage')}
                onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          ) : null}
          <GridSizeSelectorButton
            value={gridSize}
            onSelect={handleGridSizeChange}
            maxRows={10}
            maxCols={10}
            compact
            triggerClassName="mb-0.5 h-8 w-8"
          />
        </div>
      </Card>

      {positionsEnabled && positionsError ? (
        <div className="px-3 text-xs text-amber-500">{t('scalpingMoex.positionsAuthError')}</div>
      ) : null}

      {watchlist.length === 0 ? (
        <div className="flex flex-1 items-center justify-center rounded border border-dashed text-sm text-muted-foreground">
          {t('scalpingMoex.emptyWatchlist')}
        </div>
      ) : (
        <div
          className="grid min-h-0 flex-1 gap-1 overflow-hidden px-1 pb-1"
          style={{
            gridTemplateColumns: `repeat(${gridSize.cols}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${gridSize.rows}, minmax(0, 1fr))`,
          }}
        >
          {pageItems.map((item, index) => {
            if (!item) {
              return <div key={`empty-${page}-${index}`} className="min-h-0" />;
            }
            return (
              <div key={item.symbol} className="min-h-0 overflow-hidden">
                <MoexScalpingTickerPanel
                  symbol={item.symbol}
                  dataService={dataService}
                  onRemove={removeTicker}
                  compact={compactMode}
                  position={positionsEnabled ? resolveMoexScalpingBookPosition(positionsBySymbol, item.symbol) : null}
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
