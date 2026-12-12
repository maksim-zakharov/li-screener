import { describe, expect, it } from 'vitest';
import type { MoexAlgoPattern } from '../ScalpingMoex/detection/moex-algo-detection';
import { serverTwapPatternKey } from '../ScalpingMoexTwaps/server-twap-telegram';
import {
  isReplayCnyTransferSymbol,
  peerReplayCnyTransferSymbols,
  replayAlgoTransferKey,
  toReplayTransferTwapPattern,
} from './replay-twap-transfers';

function makeAlgo(partial: Partial<MoexAlgoPattern> = {}): MoexAlgoPattern {
  return {
    volume: 100,
    side: 'buy',
    intervalMs: 1000,
    count: 8,
    startTime: 1_000_000,
    lastTime: 1_008_000,
    active: false,
    ...partial,
  };
}

describe('replay-twap-transfers', () => {
  it('isReplayCnyTransferSymbol только для юань-группы реплея', () => {
    expect(isReplayCnyTransferSymbol('CNYRUBF')).toBe(true);
    expect(isReplayCnyTransferSymbol('CNY-12.26')).toBe(true);
    expect(isReplayCnyTransferSymbol('CNYRUB_TOM')).toBe(true);
    expect(isReplayCnyTransferSymbol('CNY000000TOD')).toBe(true);
    expect(isReplayCnyTransferSymbol('SI-12.26')).toBe(false);
    expect(isReplayCnyTransferSymbol('USDRUBF')).toBe(false);
  });

  it('peerReplayCnyTransferSymbols без вечника и без текущего', () => {
    expect(peerReplayCnyTransferSymbols('CNYRUBF')).toEqual([
      'CNY-12.26',
      'CNYRUB_TOM',
      'CNY000000TOD',
    ]);
    expect(peerReplayCnyTransferSymbols('CNY-12.26')).toEqual([
      'CNYRUB_TOM',
      'CNY000000TOD',
    ]);
    expect(peerReplayCnyTransferSymbols('cnyrub_tom')).toEqual([
      'CNY-12.26',
      'CNY000000TOD',
    ]);
  });

  it('replayAlgoTransferKey совпадает с serverTwapPatternKey', () => {
    const algo = makeAlgo({ side: 'sell', volume: 50, startTime: 42, intervalMs: 11000 });
    const key = replayAlgoTransferKey(algo, 'CNYRUB_TOM');
    expect(key).toBe(
      serverTwapPatternKey(toReplayTransferTwapPattern(algo, 'CNYRUB_TOM')),
    );
  });
});
