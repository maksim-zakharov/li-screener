// @ts-nocheck
import { useMemo } from 'react';
import { useGetTradersDiariesPositionsQuery } from '../../api/traders-diaries.api';
import { useDiaryPositionDealsMap } from '../../pages/TradingDiaryPage/useDiaryPositionDealsMap';
import {
  buildMoexScalpingBookPositionsBySymbol,
  filterDiaryPositionsForWatchlist,
  type MoexScalpingBookPosition,
} from './moex-scalping-positions';

/** Интервал опроса открытых позиций дневника, ms. */
export const MOEX_SCALPING_POSITIONS_POLL_MS = 5_000;

/**
 * Загружает позиции TradersDiaries для вотчлиста скальпинга MOEX.
 * Включается только при showPositions === true.
 */
export function useMoexScalpingDiaryPositions(
  showPositions: boolean,
  watchSymbols: readonly string[],
): {
  /** Карта NORMALIZED_SYMBOL → позиция */
  bySymbol: Map<string, MoexScalpingBookPosition>;
  /** Идёт первичная загрузка */
  isLoading: boolean;
  /** Ошибка API / авторизации */
  isError: boolean;
} {
  const positionsQuery = useGetTradersDiariesPositionsQuery(undefined, {
    skip: !showPositions,
    pollingInterval: showPositions ? MOEX_SCALPING_POSITIONS_POLL_MS : 0,
  });

  const filtered = useMemo(() => {
    if (!showPositions) return [];
    return filterDiaryPositionsForWatchlist(positionsQuery.data ?? [], watchSymbols);
  }, [showPositions, positionsQuery.data, watchSymbols]);

  const { dealsByKey, isLoading: dealsLoading, isError: dealsError } = useDiaryPositionDealsMap(
    filtered,
    undefined,
    showPositions && filtered.length > 0,
  );

  const bySymbol = useMemo(() => {
    if (!showPositions) return new Map<string, MoexScalpingBookPosition>();
    return buildMoexScalpingBookPositionsBySymbol(filtered, dealsByKey);
  }, [showPositions, filtered, dealsByKey]);

  return {
    bySymbol,
    isLoading: showPositions && (positionsQuery.isLoading || dealsLoading),
    isError: showPositions && (positionsQuery.isError || dealsError),
  };
}
