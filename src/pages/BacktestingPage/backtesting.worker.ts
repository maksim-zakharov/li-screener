// @ts-nocheck
import './backtesting-worker-polyfill';

import { unpackBacktestAlignedBars } from './backtesting-aligned-bars-pack';
import { runBacktest } from './backtesting-engine';
import { buildBacktestStoredMtmEquity } from './backtesting-mtm-equity-finalize';
import type { BacktestLoadedData } from './backtesting-types';
import type { BacktestWorkerRequest, BacktestWorkerResponse } from './backtesting-worker-protocol';

/** Доля MTM в общей шкале прогресса (после движка) */
const MTM_PROGRESS_SHARE = 0.15;

/**
 * Web Worker: runBacktest + MTM-эквити/просадка вне main thread.
 */
self.onmessage = (event: MessageEvent<BacktestWorkerRequest>) => {
  const message = event.data;
  if (message == null || message.type !== 'run' || typeof message.id !== 'string') {
    return;
  }

  const postProgress = (current: number, total: number, label: string, percent: number): void => {
    const response: BacktestWorkerResponse = {
      type: 'progress',
      id: message.id,
      current,
      total,
      label,
      percent: Math.max(0, Math.min(100, Math.round(percent))),
    };
    self.postMessage(response);
  };

  try {
    const alignedBars = unpackBacktestAlignedBars(message.data.packedBars);
    const loadedData: BacktestLoadedData = {
      legHistories: {},
      spreadHistory: [],
      alignedBars,
      legFundingHistories: message.data.legFundingHistories,
      ...(message.data.legInitialMargins != null
        ? { legInitialMargins: message.data.legInitialMargins }
        : {}),
    };

    const engineShare = 1 - MTM_PROGRESS_SHARE;
    const full = runBacktest(loadedData, message.params, ({ current, total }) => {
      const engineRatio = total > 0 ? current / total : 1;
      postProgress(current, total, 'engine', engineRatio * engineShare * 100);
    });

    postProgress(alignedBars.length, alignedBars.length, 'mtm', engineShare * 100);

    const contractsBySymbol: Record<string, number> = {
      ...(message.params.legContracts ?? {}),
    };
    for (const leg of message.params.legs) {
      if (contractsBySymbol[leg.symbol] == null) {
        contractsBySymbol[leg.symbol] = 0;
      }
    }

    const mtmEquity = buildBacktestStoredMtmEquity({
      alignedBars,
      orders: full.orders,
      legs: message.params.legs,
      contractsBySymbol,
      legInitialMargins: message.data.legInitialMargins,
      legVolumes: message.data.legVolumes,
      legFundingHistories: message.data.legFundingHistories,
      propLeverage: message.params.propLeverage,
      payoutPercent: message.params.payoutPercent,
    });

    postProgress(alignedBars.length, alignedBars.length, 'mtm', 100);

    const response: BacktestWorkerResponse = {
      type: 'result',
      id: message.id,
      result: {
        orders: full.orders,
        positions: full.positions,
        totalPnl: full.totalPnl,
        mtmEquity,
      },
    };
    self.postMessage(response);
  } catch (error) {
    const response: BacktestWorkerResponse = {
      type: 'error',
      id: message.id,
      message: error instanceof Error ? error.message : String(error),
    };
    self.postMessage(response);
  }
};
