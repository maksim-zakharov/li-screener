import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CHART_DENSITY_ZONE_MIN_VOLUME,
  SERVER_DENSITY_ZONE_MIN_VOLUME,
  type ChartDensityZoneSetting,
} from '../../components/TWChart/modules/chart-density-zone-settings/chart-density-zone-settings';
import {
  ReplayDensityZoneTracker,
  advanceReplayDensityZones,
  buildReplayDensityZoneChartSegments,
  buildReplayDensityZonePaintModels,
  clusterReplayDensityZoneLevels,
  createReplayDensityZoneRealtimeEngine,
  resolveReplayDensityZoneMinVolume,
} from './replay-density-zones';
import type { ReplayTimelineEvent } from './replay-api';

const defaultSetting = (patch: Partial<ChartDensityZoneSetting> = {}): ChartDensityZoneSetting => ({
  enabled: false,
  minVolume: DEFAULT_CHART_DENSITY_ZONE_MIN_VOLUME,
  stairClip: true,
  renderMode: 'canvas',
  ...patch,
});

describe('replay-density-zones', () => {
  it('resolveReplayDensityZoneMinVolume — без override дефолт TV 2000 → 500', () => {
    expect(resolveReplayDensityZoneMinVolume(defaultSetting(), false)).toBe(
      SERVER_DENSITY_ZONE_MIN_VOLUME,
    );
  });

  it('resolveReplayDensityZoneMinVolume — явный override сохраняется', () => {
    expect(resolveReplayDensityZoneMinVolume(defaultSetting({ minVolume: 3000 }), true)).toBe(3000);
    expect(resolveReplayDensityZoneMinVolume(defaultSetting({ minVolume: 100 }), true)).toBe(
      SERVER_DENSITY_ZONE_MIN_VOLUME,
    );
  });

  it('clusterReplayDensityZoneLevels — стена ≥500 отдельно', () => {
    const got = clusterReplayDensityZoneLevels([
      { side: 'bid', price: 85100, volume: 500 },
    ]);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({
      minPrice: 85100,
      maxPrice: 85100,
      volume: 500,
    });
  });

  it('clusterReplayDensityZoneLevels — сумма должна быть строго > порога', () => {
    const got = clusterReplayDensityZoneLevels([
      { side: 'bid', price: 85100, volume: 250 },
      { side: 'bid', price: 85110, volume: 250 },
    ]);
    expect(got).toHaveLength(0);
  });

  it('clusterReplayDensityZoneLevels — окно 30 пунктов', () => {
    const got = clusterReplayDensityZoneLevels([
      { side: 'ask', price: 85000, volume: 200 },
      { side: 'ask', price: 85015, volume: 200 },
      { side: 'ask', price: 85030, volume: 200 },
      { side: 'ask', price: 85031, volume: 50 },
    ]);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({
      minPrice: 85000,
      maxPrice: 85030,
      volume: 600,
    });
  });

  it('ReplayDensityZoneTracker — появление и снятие', () => {
    const tracker = new ReplayDensityZoneTracker('SI-12.26');
    const first = tracker.onBook([{ side: 'bid', price: 85100, volume: 800 }], 1000);
    expect(first.items).toHaveLength(1);
    expect(first.items[0]?.active).toBe(true);
    const second = tracker.onBook([{ side: 'bid', price: 85100, volume: 100 }], 2000);
    expect(second.items.some((z) => z.active)).toBe(false);
    expect(second.items.some((z) => !z.active && z.finishedAtMs === 2000)).toBe(true);
  });

  it('advanceReplayDensityZones + canvas paint models для SI', () => {
    const events: ReplayTimelineEvent[] = [
      {
        t: new Date(1000).toISOString(),
        kind: 'orderbook',
        orderbook: {
          bids: [{ price: 85100, volume: 800 }],
          asks: [{ price: 85150, volume: 200 }],
        },
      },
      {
        t: new Date(2000).toISOString(),
        kind: 'orderbook',
        orderbook: {
          bids: [{ price: 85100, volume: 50 }],
          asks: [{ price: 85150, volume: 200 }],
        },
      },
    ];
    const engine = createReplayDensityZoneRealtimeEngine(events, 'SI-12.26');
    const at1 = advanceReplayDensityZones(engine, 1500);
    expect(at1.some((z) => z.active && z.volume === 800)).toBe(true);
    const models = buildReplayDensityZonePaintModels({
      zones: at1,
      chartTicker: 'SI-12.26',
      playheadMs: 1500,
      barSec: 60,
      minVolume: 500,
      stairClip: false,
    });
    expect(models.length).toBeGreaterThan(0);
    expect(models[0]?.segments.length).toBeGreaterThan(0);
    expect(models[0]?.volumeLabel).toBeTruthy();
    const stairModels = buildReplayDensityZonePaintModels({
      zones: at1,
      chartTicker: 'SI-12.26',
      playheadMs: 1500,
      barSec: 60,
      minVolume: 500,
      stairClip: true,
      candles: [
        { time: 0, open: 85090, high: 85095, low: 85080, close: 85090, volume: 10 },
      ],
    });
    // Stair ask/bid: свеча ниже стены обрезает/сдвигает край — модели остаются.
    expect(stairModels.length).toBeGreaterThan(0);
    expect(stairModels[0]?.segments.length).toBeGreaterThan(0);

    const at2 = advanceReplayDensityZones(engine, 2500);
    expect(at2.every((z) => !z.active || z.volume < 500)).toBe(true);
  });

  it('buildReplayDensityZonePaintModels — чужой тикер → пусто', () => {
    const models = buildReplayDensityZonePaintModels({
      zones: [
        {
          symbol: 'SI-12.26',
          side: 'bid',
          minPrice: 85100,
          maxPrice: 85100,
          volume: 800,
          levels: [{ side: 'bid', price: 85100, volume: 800 }],
          appearedAtMs: 1000,
          updatedAtMs: 1000,
          active: true,
          finishedAtMs: null,
        },
      ],
      chartTicker: 'CNY-12.26',
      playheadMs: 1500,
      barSec: 60,
    });
    expect(models).toEqual([]);
  });

  it('buildReplayDensityZonePaintModels — CNY зона на CNY графике', () => {
    const models = buildReplayDensityZonePaintModels({
      zones: [
        {
          symbol: 'CNY-12.26',
          side: 'ask',
          minPrice: 11.1,
          maxPrice: 11.12,
          volume: 25_000,
          levels: [
            { side: 'ask', price: 11.1, volume: 12_000 },
            { side: 'ask', price: 11.12, volume: 13_000 },
          ],
          appearedAtMs: 1000,
          updatedAtMs: 1000,
          active: true,
          finishedAtMs: null,
        },
      ],
      chartTicker: 'CNY-12.26',
      playheadMs: 1500,
      barSec: 60,
      minVolume: 20_000,
    });
    expect(models).toHaveLength(1);
  });

  it('buildReplayDensityZoneChartSegments — чужой тикер → пусто (legacy)', () => {
    const segments = buildReplayDensityZoneChartSegments({
      zones: [
        {
          symbol: 'SI-12.26',
          side: 'bid',
          minPrice: 85100,
          maxPrice: 85100,
          volume: 800,
          levels: [{ side: 'bid', price: 85100, volume: 800 }],
          appearedAtMs: 1000,
          updatedAtMs: 1000,
          active: true,
        },
      ],
      chartTicker: 'CNY-12.26',
      playheadMs: 2000,
      barSec: 60,
    });
    expect(segments).toEqual([]);
  });
});
