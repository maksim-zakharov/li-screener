// @ts-nocheck
import type { AlorServerIceLevel, AlorServerSizeHit, AlorServerTwapPattern } from '../../api/private-ws/alor-moex.ws-client';
import type { InstrumentTwapFilters } from './instrument-twap-filters';
import {
  passesIceMinVolume,
  passesSizeMinVolume,
  passesTwapMinDuration,
  passesTwapMinVolume,
} from './twap-filters';

/**
 * Фильтрует TWAP-паттерны порогами инструмента.
 * 0 = без доп. фильтра (данные уже отфильтрованы списком/сервером).
 */
export function filterPatternsByInstrumentFilters(
  patterns: readonly AlorServerTwapPattern[],
  filters: InstrumentTwapFilters,
): AlorServerTwapPattern[] {
  if (!(filters.minTwapVolume > 0) && !(filters.minDurationSec > 0)) {
    return [...patterns];
  }
  return patterns.filter((item) => {
    if (filters.minTwapVolume > 0) {
      if (
        !passesTwapMinVolume(item.volume, item.symbol, {
          [item.symbol]: filters.minTwapVolume,
        })
      ) {
        return false;
      }
    }
    return passesTwapMinDuration(item.startTime, item.lastTime, filters.minDurationSec);
  });
}

/**
 * Фильтрует sizes порогом инструмента (0 = без доп. фильтра).
 */
export function filterSizesByInstrumentFilters(
  sizes: readonly AlorServerSizeHit[],
  filters: InstrumentTwapFilters,
): AlorServerSizeHit[] {
  if (!(filters.minSizeVolume > 0)) return [...sizes];
  return sizes.filter((hit) =>
    passesSizeMinVolume(hit.qty, hit.symbol, { [hit.symbol]: filters.minSizeVolume }, {
      minPrice: hit.minPrice,
      maxPrice: hit.maxPrice,
    }),
  );
}

/**
 * Фильтрует ice порогом инструмента (0 = без доп. фильтра).
 */
export function filterIcesByInstrumentFilters(
  ices: readonly AlorServerIceLevel[],
  filters: InstrumentTwapFilters,
): AlorServerIceLevel[] {
  if (!(filters.minIceVolume > 0)) return [...ices];
  return ices.filter((item) =>
    passesIceMinVolume(item.volume, filters.minIceVolume, item.symbol, item.price),
  );
}
