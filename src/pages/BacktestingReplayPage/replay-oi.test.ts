import { describe, expect, it } from 'vitest';
import type { IAlgopackOiHistoryPoint } from '../../api/algopack.api';
import {
  buildReplayOiDeltaHistograms,
  buildReplayOiDeltaSeries,
  dropTrailingReplayOiSpikes,
  mapAlgopackOiHistoryToReplaySeries,
  replaySymbolSupportsOpenInterest,
} from './replay-oi';

describe('replay-oi', () => {
  it('replaySymbolSupportsOpenInterest для датированных и RUBF', () => {
    expect(replaySymbolSupportsOpenInterest('SI-12.26')).toBe(true);
    expect(replaySymbolSupportsOpenInterest('CNYRUBF')).toBe(true);
    expect(replaySymbolSupportsOpenInterest('IMOEXF')).toBe(true);
    expect(replaySymbolSupportsOpenInterest('BTCUSDT')).toBe(false);
  });

  it('mapAlgopackOiHistoryToReplaySeries строит long/short/clients', () => {
    const items: IAlgopackOiHistoryPoint[] = [
      {
        time: 1_700_000_000,
        fizLong: 1000,
        fizShort: 400,
        fizLongClients: 10,
        fizShortClients: 8,
        yurLong: 2000,
        yurShort: 1500,
        yurLongClients: 5,
        yurShortClients: 4,
        fiz: 1000,
        yur: 2000,
        value: 3000,
      },
      {
        time: 1_700_000_300,
        fizLong: 1100,
        fizShort: 420,
        fizLongClients: 11,
        fizShortClients: 9,
        yurLong: 2100,
        yurShort: 1600,
        yurLongClients: 6,
        yurShortClients: 5,
        fiz: 1100,
        yur: 2100,
        value: 3200,
      },
    ];
    const series = mapAlgopackOiHistoryToReplaySeries(items);
    expect(series.fizLong).toEqual([
      { time: 1_700_000_000, value: 1000 },
      { time: 1_700_000_300, value: 1100 },
    ]);
    expect(series.fizShort[0]).toEqual({ time: 1_700_000_000, value: 400 });
    expect(series.fizLongClients[0]).toEqual({ time: 1_700_000_000, value: 10 });
    expect(series.yurShort[1]).toEqual({ time: 1_700_000_300, value: 1600 });
    expect(series.fiz).toEqual(series.fizLong);
    expect(series.yur).toEqual(series.yurLong);
  });

  it('берёт модуль отрицательного fizShort/yurShort', () => {
    const series = mapAlgopackOiHistoryToReplaySeries([
      {
        time: 1_700_000_000,
        fizShort: -400,
        yurShort: -1500,
        fizLong: 1,
        yurLong: 1,
        value: 2,
      },
    ]);
    expect(series.fizShort).toEqual([{ time: 1_700_000_000, value: 400 }]);
    expect(series.yurShort).toEqual([{ time: 1_700_000_000, value: 1500 }]);
  });

  it('buildReplayOiDeltaSeries считает разницу соседних точек', () => {
    expect(
      buildReplayOiDeltaSeries([
        { time: 1, value: 1000 },
        { time: 2, value: 1100 },
        { time: 3, value: 1050 },
      ]),
    ).toEqual([
      { time: 2, value: 100 },
      { time: 3, value: -50 },
    ]);
  });

  it('buildReplayOiDeltaHistograms строит 4 дельты', () => {
    const series = mapAlgopackOiHistoryToReplaySeries([
      {
        time: 1_700_000_000,
        fizLong: 1000,
        fizShort: 400,
        yurLong: 2000,
        yurShort: 1500,
        value: 3000,
      },
      {
        time: 1_700_000_300,
        fizLong: 1100,
        fizShort: 380,
        yurLong: 1900,
        yurShort: 1600,
        value: 3000,
      },
    ]);
    const deltas = buildReplayOiDeltaHistograms(series);
    expect(deltas.fizLong).toEqual([{ time: 1_700_000_300, value: 100 }]);
    expect(deltas.fizShort).toEqual([{ time: 1_700_000_300, value: -20 }]);
    expect(deltas.yurLong).toEqual([{ time: 1_700_000_300, value: -100 }]);
    expect(deltas.yurShort).toEqual([{ time: 1_700_000_300, value: 100 }]);
  });

  it('dropTrailingReplayOiSpikes срезает обвал на хвосте', () => {
    const points = [
      { time: 1, value: 1000 },
      { time: 2, value: 1100 },
      { time: 3, value: 100 },
    ];
    expect(dropTrailingReplayOiSpikes(points).map((p) => p.value)).toEqual([1000, 1100]);
  });
});
