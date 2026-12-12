// @ts-nocheck
import { useEffect, useMemo, useState } from 'react';

import {
  isBacktestingHyperliquidLeg,
  isBacktestingMoexLeg,
  setBacktestingHyperliquidLotNotionalOverrides,
} from './backtesting-leg-buying-power';
import {
  fetchBacktestingHyperliquidLotNotionalsCached,
  fetchBacktestingMoexLiveLegBundleCached,
  getCachedBacktestingHyperliquidLotNotionals,
  getCachedBacktestingMoexLiveBundle,
  type BacktestingLiveLegNotionals,
  type BacktestingLiveMoexLegRef,
  type BacktestingMoexLiveLegBundle,
} from './backtesting-live-leg-notionals';

/**
 * Live-номиналы только для выбранных ног пары:
 * HL — mark/mid только по нужным dex (`xyz`…); MOEX — цена × стоимость пункта + ГО Heavy.
 * Запрос на каждый набор ног — один раз (кэш + без refetch пустого HL).
 */
export function useBacktestingLiveLegNotionals(
  legs: { symbol: string }[],
  moexFetchBySymbol: Record<string, string> = {},
): BacktestingLiveLegNotionals {
  const hyperliquidSymbols = useMemo(
    () => legs.map((leg) => leg.symbol.trim()).filter((symbol) => isBacktestingHyperliquidLeg(symbol)),
    [legs],
  );
  const moexLegs = useMemo((): BacktestingLiveMoexLegRef[] => {
    return legs
      .map((leg) => {
        const symbol = leg.symbol.trim();
        if (!isBacktestingMoexLeg(symbol)) {
          return null;
        }
        const fetchSymbol = (moexFetchBySymbol[symbol] ?? symbol).trim();
        return { symbol, fetchSymbol };
      })
      .filter((leg): leg is BacktestingLiveMoexLegRef => leg != null);
  }, [legs, moexFetchBySymbol]);

  const hyperliquidSymbolsKey = hyperliquidSymbols.join('\0');
  const moexLegsKey = moexLegs.map((leg) => `${leg.symbol}=${leg.fetchSymbol}`).join('\0');

  const [hyperliquidUsdBySymbol, setHyperliquidUsdBySymbol] = useState<Record<string, number>>(() => {
    if (!hyperliquidSymbolsKey) {
      return {};
    }
    return getCachedBacktestingHyperliquidLotNotionals(hyperliquidSymbolsKey) ?? {};
  });

  useEffect(() => {
    if (!hyperliquidSymbolsKey) {
      setHyperliquidUsdBySymbol({});
      return;
    }
    const cached = getCachedBacktestingHyperliquidLotNotionals(hyperliquidSymbolsKey);
    if (cached != null && Object.keys(cached).length > 0) {
      setHyperliquidUsdBySymbol(cached);
      return;
    }
    const selected = hyperliquidSymbolsKey.split('\0').filter(Boolean);
    let cancelled = false;
    void fetchBacktestingHyperliquidLotNotionalsCached(hyperliquidSymbolsKey, selected)
      .then((map) => {
        if (!cancelled) {
          setHyperliquidUsdBySymbol(map);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHyperliquidUsdBySymbol({});
        }
      });
    return () => {
      cancelled = true;
    };
  }, [hyperliquidSymbolsKey]);

  useEffect(() => {
    if (Object.keys(hyperliquidUsdBySymbol).length > 0) {
      setBacktestingHyperliquidLotNotionalOverrides(hyperliquidUsdBySymbol);
      return;
    }
    setBacktestingHyperliquidLotNotionalOverrides(null);
  }, [hyperliquidUsdBySymbol]);

  const emptyBundle: BacktestingMoexLiveLegBundle = { volumes: {}, initialMargins: {} };
  const [moexBundle, setMoexBundle] = useState<BacktestingMoexLiveLegBundle>(() => {
    if (!moexLegsKey) {
      return emptyBundle;
    }
    return getCachedBacktestingMoexLiveBundle(moexLegsKey) ?? emptyBundle;
  });

  useEffect(() => {
    if (!moexLegsKey) {
      setMoexBundle({ volumes: {}, initialMargins: {} });
      return;
    }
    const cached = getCachedBacktestingMoexLiveBundle(moexLegsKey);
    if (cached != null) {
      setMoexBundle(cached);
      return;
    }
    const selected = moexLegsKey.split('\0').map((pair) => {
      const eq = pair.indexOf('=');
      return {
        symbol: pair.slice(0, eq),
        fetchSymbol: pair.slice(eq + 1),
      };
    });
    let cancelled = false;
    void fetchBacktestingMoexLiveLegBundleCached(moexLegsKey, selected).then((bundle) => {
      if (!cancelled) {
        setMoexBundle(bundle);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [moexLegsKey]);

  useEffect(() => {
    return () => {
      setBacktestingHyperliquidLotNotionalOverrides(null);
    };
  }, []);

  return useMemo(() => {
    const live: BacktestingLiveLegNotionals = {};
    if (Object.keys(hyperliquidUsdBySymbol).length > 0) {
      live.hyperliquidUsdBySymbol = hyperliquidUsdBySymbol;
    }
    if (Object.keys(moexBundle.volumes).length > 0) {
      live.moexVolumeRubBySymbol = moexBundle.volumes;
    }
    if (Object.keys(moexBundle.initialMargins).length > 0) {
      live.moexInitialMarginRubBySymbol = moexBundle.initialMargins;
    }
    return live;
  }, [hyperliquidUsdBySymbol, moexBundle]);
}
