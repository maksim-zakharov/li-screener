import {
  CSCALP_SIGNAL_SOUNDS,
  DENSITY_CUSTOM_SIGNAL_SOUNDS,
  ICEBERG_CUSTOM_SIGNAL_SOUNDS,
  icebergSignalBareSymbol,
  playDensityFinishedSignal,
  playDensityRemovedSignal,
  playIcebergFinishedSignal,
  resolveDensitySignalSound,
  resolveIcebergSignalSound,
  resolveIcebergSignalSoundsForLevels,
} from './scalp-signal-sounds';

describe('scalp-signal-sounds iceberg', () => {
  it('нормализует bare-тикер без префикса биржи', () => {
    expect(icebergSignalBareSymbol('MOEX:CNYRUB_TOM')).toBe('CNYRUB_TOM');
    expect(icebergSignalBareSymbol(' cnyrub_tom ')).toBe('CNYRUB_TOM');
  });

  it('для CNYRUB_TOM ask/bid отдаёт кастомные шорт/лонг', () => {
    expect(resolveIcebergSignalSound('CNYRUB_TOM', 'ask')).toBe(
      ICEBERG_CUSTOM_SIGNAL_SOUNDS.cnyrubTomShort,
    );
    expect(resolveIcebergSignalSound('MOEX:CNYRUB_TOM', 'bid')).toBe(
      ICEBERG_CUSTOM_SIGNAL_SOUNDS.cnyrubTomLong,
    );
  });

  it('для CNY000000TOD ask/bid отдаёт кастомные шорт/лонг', () => {
    expect(resolveIcebergSignalSound('CNY000000TOD', 'ask')).toBe(
      ICEBERG_CUSTOM_SIGNAL_SOUNDS.cnyTodShort,
    );
    expect(resolveIcebergSignalSound('MOEX:CNY000000TOD', 'bid')).toBe(
      ICEBERG_CUSTOM_SIGNAL_SOUNDS.cnyTodLong,
    );
  });

  it('для CNY-12.26 ask/bid отдаёт кастомные шорт/лонг', () => {
    expect(resolveIcebergSignalSound('CNY-12.26', 'ask')).toBe(
      ICEBERG_CUSTOM_SIGNAL_SOUNDS.cnyFutShort,
    );
    expect(resolveIcebergSignalSound('MOEX:CNY-12.26', 'bid')).toBe(
      ICEBERG_CUSTOM_SIGNAL_SOUNDS.cnyFutLong,
    );
  });

  it('для CNYRUBF ask/bid отдаёт кастомные шорт/лонг', () => {
    expect(resolveIcebergSignalSound('CNYRUBF', 'ask')).toBe(
      ICEBERG_CUSTOM_SIGNAL_SOUNDS.cnyrubfShort,
    );
    expect(resolveIcebergSignalSound('MOEX:CNYRUBF', 'bid')).toBe(
      ICEBERG_CUSTOM_SIGNAL_SOUNDS.cnyrubfLong,
    );
  });

  it('для прочих тикеров — общий CScalp iceberg', () => {
    expect(resolveIcebergSignalSound('SI-12.26', 'ask')).toBe(
      CSCALP_SIGNAL_SOUNDS.orderbookIceberg,
    );
    expect(resolveIcebergSignalSound('SI-12.26', 'bid')).toBe(
      CSCALP_SIGNAL_SOUNDS.orderbookIceberg,
    );
  });

  it('в пачке уровней отдаёт уникальные звуки по сторонам', () => {
    expect(resolveIcebergSignalSoundsForLevels('CNYRUB_TOM', [{ side: 'bid' }])).toEqual([
      ICEBERG_CUSTOM_SIGNAL_SOUNDS.cnyrubTomLong,
    ]);
    expect(
      resolveIcebergSignalSoundsForLevels('CNYRUB_TOM', [{ side: 'bid' }, { side: 'ask' }]).sort(),
    ).toEqual(
      [ICEBERG_CUSTOM_SIGNAL_SOUNDS.cnyrubTomLong, ICEBERG_CUSTOM_SIGNAL_SOUNDS.cnyrubTomShort].sort(),
    );
  });

  it('finished указывает на OrderbookIceberg_Finished.mp3', () => {
    expect(ICEBERG_CUSTOM_SIGNAL_SOUNDS.finished).toBe('/sounds/custom/OrderbookIceberg_Finished.mp3');
    expect(typeof playIcebergFinishedSignal).toBe('function');
  });
});

describe('scalp-signal-sounds density', () => {
  it('для SI bid/ask отдаёт кастомные long/short', () => {
    expect(resolveDensitySignalSound('SI-12.26', 'bid')).toBe(DENSITY_CUSTOM_SIGNAL_SOUNDS.siLong);
    expect(resolveDensitySignalSound('MOEX:SI-3.27', 'bid')).toBe(DENSITY_CUSTOM_SIGNAL_SOUNDS.siLong);
    expect(resolveDensitySignalSound('SI-12.26', 'ask')).toBe(DENSITY_CUSTOM_SIGNAL_SOUNDS.siShort);
    expect(resolveDensitySignalSound('MOEX:SI-3.27', 'ask')).toBe(DENSITY_CUSTOM_SIGNAL_SOUNDS.siShort);
  });

  it('для EU ask отдаёт кастомный short', () => {
    expect(resolveDensitySignalSound('EU-12.26', 'ask')).toBe(DENSITY_CUSTOM_SIGNAL_SOUNDS.euShort);
    expect(resolveDensitySignalSound('MOEX:EU-3.27', 'ask')).toBe(DENSITY_CUSTOM_SIGNAL_SOUNDS.euShort);
    expect(DENSITY_CUSTOM_SIGNAL_SOUNDS.euShort).toBe('/sounds/custom/OrderbookDensity_EU_Ask.mp3');
  });

  it('для прочих тикеров — CScalp big amount', () => {
    expect(resolveDensitySignalSound('CNYRUB_TOM', 'bid')).toBe(CSCALP_SIGNAL_SOUNDS.orderbookBigAmount);
    expect(resolveDensitySignalSound('EU-12.26', 'bid')).toBe(CSCALP_SIGNAL_SOUNDS.orderbookBigAmount);
  });

  it('finished плотности указывает на OrderbookIceberg_Finished.mp3', () => {
    expect(DENSITY_CUSTOM_SIGNAL_SOUNDS.finished).toBe('/sounds/custom/OrderbookIceberg_Finished.mp3');
    expect(typeof playDensityFinishedSignal).toBe('function');
  });

  it('убрали — OrderbookDensity_Removed.mp3', () => {
    expect(DENSITY_CUSTOM_SIGNAL_SOUNDS.removed).toBe('/sounds/custom/OrderbookDensity_Removed.mp3');
    expect(typeof playDensityRemovedSignal).toBe('function');
  });
});
