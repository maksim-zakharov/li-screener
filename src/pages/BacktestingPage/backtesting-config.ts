// @ts-nocheck
import { isMoexNamedPerpetualTicker } from '@/api/utils/tickers';

/** Таймфрейм бектестинга */
export type BacktestingTimeframe = '5m' | '15m' | '1h';

/** Конфигурация одной ноги арбитражной пары */
export interface BacktestingLeg {
  /** Символ инструмента */
  symbol: string;
  /** Подпись поля ввода суммы позиции */
  label: string;
}

/** Конфигурация арбитражной пары для бектестинга */
export interface BacktestingPairConfig {
  /** Уникальный идентификатор пары */
  id: string;
  /** Отображаемое название */
  label: string;
  /** Ноги пары */
  legs: BacktestingLeg[];
  /** Parity close при ratio = 1 (по умолчанию 100, как TWChart) */
  spreadParity?: number;
  /** Множители шагов при склейке A/B/C (длина = legs.length - 1) */
  mergeStepMultiples?: number[];
  /** Делитель Y графика спреда (только отображение, не влияет на бектест) */
  chartDisplayDivisor?: number;
}

/** Parity спреда по умолчанию */
export const DEFAULT_BACKTESTING_SPREAD_PARITY = 100;

/** Кварталы MOEX для спредов бэктеста */
export const BACKTESTING_QUARTER_LABELS = [
  '3.23',
  '6.23',
  '9.23',
  '12.23',
  '3.24',
  '6.24',
  '9.24',
  '12.24',
  '3.25',
  '6.25',
  '9.25',
  '12.25',
  '3.26',
  '6.26',
  '9.26',
  '12.26',
  '3.27',
] as const;

/** Как роллить контракты MOEX в шаблоне */
export type BacktestingContractRollKind = 'quarter' | 'month';

/**
 * Собирает ярлыки `M.YY` помесячно от fromLabel до toLabel включительно.
 */
export function buildBacktestingMonthLabels(fromLabel: string, toLabel: string): string[] {
  const parse = (label: string): { month: number; year: number } | null => {
    const match = label.trim().match(/^(\d{1,2})\.(\d{2})$/);
    if (!match) {
      return null;
    }
    const month = Number(match[1]);
    const year = 2000 + Number(match[2]);
    if (!Number.isFinite(month) || !Number.isFinite(year) || month < 1 || month > 12) {
      return null;
    }
    return { month, year };
  };

  const from = parse(fromLabel);
  const to = parse(toLabel);
  if (from == null || to == null) {
    return [];
  }

  const labels: string[] = [];
  let { month, year } = from;
  while (year < to.year || (year === to.year && month <= to.month)) {
    labels.push(`${month}.${String(year).slice(2)}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return labels;
}

/** Месячные контракты BR/NG (нефть, газ) для спредов бэктеста */
export const BACKTESTING_MONTH_LABELS = buildBacktestingMonthLabels('1.23', '6.27');

/** Id пары по умолчанию */
export const DEFAULT_BACKTESTING_PAIR_ID = 'si-cny-usdcnh-6-26';

/** Старые id пар до добавления кварталов → актуальные id */
export const BACKTESTING_LEGACY_PAIR_ID_MAP: Record<string, string> = {
  'si-cny-usdcnh': 'si-cny-usdcnh-6-26',
  'eu-cny-eurcnh': 'eu-cny-eurcnh-6-26',
  'ucny-usdcnh': 'ucny-usdcnh-6-26',
  'alibaba-9-26-hyperliquid-baba': 'alibaba-hyperliquid-baba-9-26',
};

/** Parity close для расчёта ratio */
export function getBacktestingSpreadParity(pair: BacktestingPairConfig): number {
  return pair.spreadParity ?? DEFAULT_BACKTESTING_SPREAD_PARITY;
}

/** Ratio цели относительно базы пары (100 → 1, 98.5 → 0.985) */
export function getBacktestingSpreadTargetRatio(spreadTarget: number, ratioBaseline: number): number {
  if (!Number.isFinite(spreadTarget) || !Number.isFinite(ratioBaseline) || ratioBaseline <= 0) {
    return 1;
  }
  return spreadTarget / ratioBaseline;
}

/** Делитель шкалы Y графика спреда (1 = без масштабирования) */
export function getBacktestingChartDisplayDivisor(pair: BacktestingPairConfig): number {
  return pair.chartDisplayDivisor ?? 1;
}

/** Курс USD→RUB для пересчёта PnL ног _xp (цены в долларах) */
export const BACKTESTING_XP_PNL_USD_RUB_RATE = 75;

/** Курс EUR→RUB для объёма/маржи MOEX EU (1 EU ≈ 82к ₽) */
export const BACKTESTING_EUR_RUB_RATE = 82;

/** Курс EUR→RUB для объёма/маржи MOEX ED (1 ED ≈ 89к ₽) */
export const BACKTESTING_ED_EUR_RUB_RATE = 89;

/** Курс CNY→RUB для объёма/маржи MOEX CNY (1 CNY ≈ 10 340 ₽) */
export const BACKTESTING_CNY_RUB_RATE = 10.34;

/** Курс CNY→RUB для объёма/маржи MOEX UCNY (1 UCNY ≈ 71 930 ₽) */
export const BACKTESTING_UCNY_CNY_RUB_RATE = 78.07;

/** Курс EUR→USD для объёма EURCNH_xp (валюта учёта — доллар) */
export const BACKTESTING_EUR_USD_RATE = 1.09;

/** Нога Twelve Data (`TD:CNY-RUB`) */
export function isBacktestingTwelveDataLeg(symbol: string): boolean {
  const u = symbol.trim().toUpperCase();
  return u.startsWith('TD:') || u.startsWith('TWELVEDATA:');
}

/** Нога Цифры (`CIFRA:USDT-RUB.IMEX`) */
export function isBacktestingCifraLeg(symbol: string): boolean {
  return symbol.trim().toUpperCase().startsWith('CIFRA:');
}

/** Нога AlfaForex MT5 (`ALFAFX:USDRUB`) */
export function isBacktestingAlfaForexLeg(symbol: string): boolean {
  return symbol.trim().toUpperCase().startsWith('ALFAFX:');
}

/** Нога BCS Forex MT5 (`BCSFX:USDRUB`) */
export function isBacktestingBcsForexLeg(symbol: string): boolean {
  return symbol.trim().toUpperCase().startsWith('BCSFX:');
}

/** Нога Vantage (`VANTAGE:XAUUSD`, `VANTAGE:XAGUSD`) */
export function isBacktestingVantageLeg(symbol: string): boolean {
  return symbol.trim().toUpperCase().startsWith('VANTAGE:');
}

/** AlfaForex USD/RUB (`ALFAFX:USDRUB`) */
export function isBacktestingAlfaForexUsdRubLeg(symbol: string): boolean {
  const trimmed = symbol.trim().toUpperCase();
  if (!isBacktestingAlfaForexLeg(trimmed)) {
    return false;
  }
  return trimmed === 'ALFAFX:USDRUB' || trimmed.endsWith(':USDRUB');
}

/** BCS Forex USD/RUB (`BCSFX:USDRUB`) */
export function isBacktestingBcsForexUsdRubLeg(symbol: string): boolean {
  const trimmed = symbol.trim().toUpperCase();
  if (!isBacktestingBcsForexLeg(trimmed)) {
    return false;
  }
  return trimmed === 'BCSFX:USDRUB' || trimmed.endsWith(':USDRUB');
}

/** AlfaForex CNY/RUB (`ALFAFX:CNYRUB`) */
export function isBacktestingAlfaForexCnyRubLeg(symbol: string): boolean {
  const trimmed = symbol.trim().toUpperCase();
  if (!isBacktestingAlfaForexLeg(trimmed)) {
    return false;
  }
  return trimmed === 'ALFAFX:CNYRUB' || trimmed.endsWith(':CNYRUB') || trimmed.endsWith(':CNHRUB');
}

/** BCS Forex CNY/RUB (`BCSFX:CNYRUB`) */
export function isBacktestingBcsForexCnyRubLeg(symbol: string): boolean {
  const trimmed = symbol.trim().toUpperCase();
  if (!isBacktestingBcsForexLeg(trimmed)) {
    return false;
  }
  return trimmed === 'BCSFX:CNYRUB' || trimmed.endsWith(':CNYRUB') || trimmed.endsWith(':CNHRUB');
}

/** FXPRO спот-металл без `_xp` (`XAUUSD`, `FXPRO:XAUUSD`, …) */
export function isBacktestingFxproMetalSpotLeg(symbol: string): boolean {
  const u = symbol
    .trim()
    .toUpperCase()
    .replace(/^FXPRO:/, '')
    .replace(/^FOREX:/, '');
  return u === 'XAUUSD' || u === 'XAGUSD' || u === 'XPTUSD' || u === 'XPDUSD';
}

/** Bare-символ FXPRO металла (`FXPRO:XAUUSD` → `XAUUSD`) */
export function getBacktestingFxproMetalSpotBare(symbol: string): string | null {
  if (!isBacktestingFxproMetalSpotLeg(symbol)) {
    return null;
  }
  return symbol
    .trim()
    .toUpperCase()
    .replace(/^FXPRO:/, '')
    .replace(/^FOREX:/, '');
}

/** FXPRO спот нефть/газ без `_xp` (`BRENT`, …) */
export function isBacktestingFxproEnergySpotLeg(symbol: string): boolean {
  const u = symbol.trim().toUpperCase();
  return u === 'BRENT' || u === 'WTI';
}

/** FXPRO межбанк без `_xp` / Twelve Data / Cifra / AlfaForex / BCS Forex: котировка уже в ₽ */
export function isBacktestingRubQuotedForexLeg(symbol: string): boolean {
  const trimmed = symbol.trim().toUpperCase();
  if (trimmed === 'USDRUB' || trimmed === 'EURRUB') {
    return true;
  }
  if (isBacktestingCifraUsdtRubLeg(trimmed)) {
    return true;
  }
  if (
    isBacktestingAlfaForexUsdRubLeg(trimmed) ||
    isBacktestingAlfaForexCnyRubLeg(trimmed) ||
    isBacktestingBcsForexUsdRubLeg(trimmed) ||
    isBacktestingBcsForexCnyRubLeg(trimmed)
  ) {
    return true;
  }
  if (isBacktestingAlfaForexLeg(trimmed)) {
    const api = trimmed.slice('ALFAFX:'.length);
    return api === 'EURRUB' || api.endsWith('RUB');
  }
  if (isBacktestingBcsForexLeg(trimmed)) {
    const api = trimmed.slice('BCSFX:'.length);
    return api === 'EURRUB' || api.endsWith('RUB');
  }
  if (!isBacktestingTwelveDataLeg(trimmed)) {
    return false;
  }
  /** `TD:CNY-RUB` / legacy `TWELVEDATA:CNY%2FRUB` / `…/RUB` */
  return trimmed.includes('%2FRUB') || trimmed.includes('-RUB') || trimmed.endsWith('/RUB');
}

/** Twelve Data USD/RUB (`TD:USD-RUB` / legacy `TWELVEDATA:USD%2FRUB`) */
export function isBacktestingTwelveDataUsdRubLeg(symbol: string): boolean {
  const trimmed = symbol.trim().toUpperCase();
  if (!isBacktestingTwelveDataLeg(trimmed)) {
    return false;
  }
  return (
    trimmed.includes('USD-RUB') ||
    trimmed.includes('USD%2FRUB') ||
    trimmed.includes('USD/RUB') ||
    trimmed.endsWith(':USDRUB')
  );
}

/** Цифра USDT/RUB (`CIFRA:USDT-RUB.IMEX` / `CIFRA:USDT-RUB`) */
export function isBacktestingCifraUsdtRubLeg(symbol: string): boolean {
  const trimmed = symbol.trim().toUpperCase();
  if (!isBacktestingCifraLeg(trimmed)) {
    return false;
  }
  const api = trimmed.slice('CIFRA:'.length);
  return (
    api === 'USDT-RUB.IMEX' ||
    api === 'USDT.RUB.IMEX' ||
    api === 'USDT-RUB' ||
    api === 'USDT/RUB' ||
    api === 'USDTRUB' ||
    api.startsWith('USDT-RUB')
  );
}

/** Множитель PnL ноги: _xp / CEX USD — × курс USD/RUB; USDRUB/EURRUB и MOEX — 1 */
export function getBacktestingLegPnlMultiplier(symbol: string): number {
  if (isBacktestingRubQuotedForexLeg(symbol)) {
    return 1;
  }
  if (isBacktestingUsdHedgeLeg(symbol)) {
    return BACKTESTING_XP_PNL_USD_RUB_RATE;
  }
  return 1;
}

/** Forex CNH без `_xp` (`USDCNH`, `FXPRO:USDCNH`, `EURCNH`) — хедж в USD */
function isBacktestingFxproUsdcnhLikeLeg(symbol: string): boolean {
  const bare = symbol
    .trim()
    .toUpperCase()
    .replace(/^FXPRO:/, '')
    .replace(/^FOREX:/, '');
  return bare === 'USDCNH' || bare === 'EURCNH';
}

/** Forex _xp / FXPRO `#Cocoa_*` / USDCNH / металлы FXPRO / USDRUB|EURRUB / Twelve Data / Cifra / AlfaForex / BCS / Vantage или CEX USD (Hyperliquid / Binance / Bybit / Aster и т.п.) */
export function isBacktestingUsdHedgeLeg(symbol: string): boolean {
  const trimmed = symbol.trim();
  return (
    trimmed.endsWith('_xp') ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('HYPERLIQUID:') ||
    trimmed.toUpperCase().startsWith('BINANCE:') ||
    trimmed.toUpperCase().startsWith('BYBIT:') ||
    trimmed.toUpperCase().startsWith('ASTER:') ||
    trimmed.toUpperCase().startsWith('HOTCOIN:') ||
    trimmed.toUpperCase().startsWith('BLOFIN:') ||
    trimmed.toUpperCase().startsWith('GATEIO:') ||
    trimmed.toUpperCase().startsWith('GATE:') ||
    trimmed.toUpperCase().startsWith('OKX:') ||
    trimmed.toUpperCase().startsWith('XT:') ||
    isBacktestingFxproUsdcnhLikeLeg(trimmed) ||
    isBacktestingTwelveDataLeg(trimmed) ||
    isBacktestingCifraLeg(trimmed) ||
    isBacktestingAlfaForexLeg(trimmed) ||
    isBacktestingBcsForexLeg(trimmed) ||
    isBacktestingVantageLeg(trimmed) ||
    isBacktestingFxproMetalSpotLeg(trimmed) ||
    isBacktestingFxproEnergySpotLeg(trimmed) ||
    isBacktestingRubQuotedForexLeg(trimmed)
  );
}

/** MOEX-базы контрактов с суффиксом M.YY (SI-6.26, BR-10.26, …) */
export const BACKTESTING_MOEX_QUARTERLY_LEG_BASES = [
  'SI',
  'EU',
  'CNY',
  'UCNY',
  'GOLD',
  'SILV',
  'PLT',
  'PLD',
  'ED',
  'ALIBABA',
  'GAZR',
  'SBRF',
  'MIX',
  'BR',
  'NG',
  'BTC',
  'ETH',
] as const;

/** Базы месячных контрактов MOEX */
export const BACKTESTING_MOEX_MONTHLY_LEG_BASES = ['BR', 'NG', 'BTC', 'ETH'] as const;

function quarterToIdSuffix(quarter: string): string {
  return quarter.replace('.', '-');
}

function buildMoexQuarterlyLegRegex(): RegExp {
  const bases = BACKTESTING_MOEX_QUARTERLY_LEG_BASES.join('|');
  return new RegExp(`^(${bases})-(\\d+\\.\\d+)$`);
}

const MOEX_QUARTERLY_LEG_REGEX = buildMoexQuarterlyLegRegex();

/** Режим бэктеста: один контракт или все кварталы шаблона */
export type BacktestingRunMode = 'contract' | 'all-contracts';

/** Id шаблона пары по умолчанию */
export const DEFAULT_BACKTESTING_PAIR_TEMPLATE_ID = 'si-cny-usdcnh';

/** Шаблон квартальной пары (без привязки к конкретному контракту) */
export interface BacktestingPairTemplate {
  /** Уникальный id шаблона */
  id: string;
  /** Отображаемое название */
  label: string;
  /** MOEX-ноги (без квартала) */
  moexLegs: string[];
  /**
   * Forex- / CEX-нога.
   * Если не задана — только MOEX-ноги (SI/CNY, SI/CNY/UCNY, EU/CNY/ED).
   */
  forexLeg?: string;
  /**
   * Порядок деления: forex первая, иначе последняя (SI/CNY/USDCNH, ED/UCNY/EURCNH).
   * Влияет на формулу спреда и стороны long/short.
   */
  forexFirst?: boolean;
  /** Делитель Y графика спреда */
  chartDisplayDivisor?: number;
  /** Кварталы/месяцы контракта (если не заданы — {@link BACKTESTING_QUARTER_LABELS} или {@link BACKTESTING_MONTH_LABELS}) */
  quarters?: readonly string[];
  /**
   * Ролл: квартальный (3/6/9/12) или месячный (BR/NG).
   * По умолчанию — quarter.
   */
  rollKind?: BacktestingContractRollKind;
  /**
   * Спот / бессрочная пара: ноги без квартального суффикса.
   * В режиме «все контракты» — прогон по календарным кварталам (окно 3 мес. до M.YY).
   */
  spot?: boolean;
  /** Множители шагов склейки A/B/C (как у {@link BacktestingPairConfig.mergeStepMultiples}) */
  mergeStepMultiples?: number[];
}

/** Шаблоны квартальных пар для режима «Все контракты» */
export const BACKTESTING_PAIR_TEMPLATES: BacktestingPairTemplate[] = [
  {
    id: 'si-cny-usdcnh',
    label: 'SI/CNY/USDCNH_xp',
    moexLegs: ['SI', 'CNY'],
    forexLeg: 'USDCNH_xp',
    chartDisplayDivisor: 10,
  },
  {
    /** XT forex-perp `usdcnh_usdt` ≈ USDCNH */
    id: 'si-cny-xt-usdcnh',
    label: 'SI/CNY/XT:USDCNH',
    moexLegs: ['SI', 'CNY'],
    forexLeg: 'XT:USDCNH_USDT',
    chartDisplayDivisor: 10,
  },
  {
    /** SI/CNY без форекса (только MOEX) */
    id: 'si-cny',
    label: 'SI/CNY',
    moexLegs: ['SI', 'CNY'],
    chartDisplayDivisor: 10,
  },
  {
    id: 'si-cny-ucny',
    label: 'SI/CNY/UCNY',
    moexLegs: ['SI', 'CNY', 'UCNY'],
    chartDisplayDivisor: 10,
  },
  {
    id: 'eu-cny-eurcnh',
    label: 'EU/CNY/EURCNH_xp',
    moexLegs: ['EU', 'CNY'],
    forexLeg: 'EURCNH_xp',
    chartDisplayDivisor: 10,
  },
  {
    /** EU/CNY без форекса (только MOEX) */
    id: 'eu-cny',
    label: 'EU/CNY',
    moexLegs: ['EU', 'CNY'],
    chartDisplayDivisor: 10,
  },
  {
    /** EU/SI без форекса (синтетика EURUSD / ED sint) */
    id: 'eu-si',
    label: 'EU/SI',
    moexLegs: ['EU', 'SI'],
    chartDisplayDivisor: 10,
  },
  {
    id: 'eu-cny-ed',
    label: 'EU/CNY/ED',
    moexLegs: ['EU', 'CNY', 'ED'],
    chartDisplayDivisor: 10,
  },
  {
    /** Квартальный CNY vs вечный CNYRUBF */
    id: 'cny-cnyrubf',
    label: 'CNY/CNYRUBF',
    moexLegs: ['CNY', 'CNYRUBF'],
    chartDisplayDivisor: 10,
  },
  {
    /** Квартальный SI vs вечный USDRUBF */
    id: 'si-usdrubf',
    label: 'SI/USDRUBF',
    moexLegs: ['SI', 'USDRUBF'],
    chartDisplayDivisor: 10,
  },
  {
    /** Квартальный EU vs вечный EURRUBF */
    id: 'eu-eurrubf',
    label: 'EU/EURRUBF',
    moexLegs: ['EU', 'EURRUBF'],
    chartDisplayDivisor: 10,
  },
  {
    id: 'ed-ucny-eurcnh',
    label: 'ED/UCNY/EURCNH_xp',
    moexLegs: ['ED', 'UCNY'],
    forexLeg: 'EURCNH_xp',
    chartDisplayDivisor: 10,
  },
  {
    id: 'ucny-usdcnh',
    label: 'UCNY/USDCNH_xp',
    moexLegs: ['UCNY'],
    forexLeg: 'USDCNH_xp',
    chartDisplayDivisor: 10,
  },
  {
    id: 'gold-xauusd',
    label: 'GOLD/XAUUSD_xp',
    moexLegs: ['GOLD'],
    forexLeg: 'XAUUSD_xp',
  },
  {
    id: 'gold-xauusd-fxpro',
    label: 'GOLD/XAUUSD',
    moexLegs: ['GOLD'],
    forexLeg: 'XAUUSD',
  },
  {
    id: 'gold-xauusd-alfafx',
    label: 'GOLD/ALFAFX:XAUUSD',
    moexLegs: ['GOLD'],
    forexLeg: 'ALFAFX:XAUUSD',
  },
  {
    id: 'gold-xauusd-bcsfx',
    label: 'GOLD/BCSFX:XAUUSD',
    moexLegs: ['GOLD'],
    forexLeg: 'BCSFX:XAUUSD',
  },
  {
    id: 'gold-hyperliquid-gold',
    label: 'GOLD/HYPERLIQUID:xyz:GOLD',
    moexLegs: ['GOLD'],
    forexLeg: 'HYPERLIQUID:xyz:GOLD',
    chartDisplayDivisor: 10,
  },
  {
    id: 'silv-xagusd',
    label: 'SILV/XAGUSD_xp',
    moexLegs: ['SILV'],
    forexLeg: 'XAGUSD_xp',
  },
  {
    id: 'silv-xagusd-fxpro',
    label: 'SILV/XAGUSD',
    moexLegs: ['SILV'],
    forexLeg: 'XAGUSD',
  },
  {
    id: 'silv-xagusd-alfafx',
    label: 'SILV/ALFAFX:XAGUSD',
    moexLegs: ['SILV'],
    forexLeg: 'ALFAFX:XAGUSD',
  },
  {
    id: 'silv-xagusd-bcsfx',
    label: 'SILV/BCSFX:XAGUSD',
    moexLegs: ['SILV'],
    forexLeg: 'BCSFX:XAGUSD',
  },
  {
    id: 'silv-hyperliquid-silver',
    label: 'SILV/HYPERLIQUID:xyz:SILVER',
    moexLegs: ['SILV'],
    forexLeg: 'HYPERLIQUID:xyz:SILVER',
    chartDisplayDivisor: 10,
  },
  {
    id: 'plt-xptusd',
    label: 'PLT/XPTUSD_xp',
    moexLegs: ['PLT'],
    forexLeg: 'XPTUSD_xp',
  },
  {
    id: 'plt-xptusd-fxpro',
    label: 'PLT/XPTUSD',
    moexLegs: ['PLT'],
    forexLeg: 'XPTUSD',
  },
  {
    id: 'plt-xptusd-alfafx',
    label: 'PLT/ALFAFX:XPTUSD',
    moexLegs: ['PLT'],
    forexLeg: 'ALFAFX:XPTUSD',
  },
  {
    id: 'plt-xptusd-bcsfx',
    label: 'PLT/BCSFX:XPTUSD',
    moexLegs: ['PLT'],
    forexLeg: 'BCSFX:XPTUSD',
  },
  {
    id: 'plt-hyperliquid-platinum',
    label: 'PLT/HYPERLIQUID:xyz:PLATINUM',
    moexLegs: ['PLT'],
    forexLeg: 'HYPERLIQUID:xyz:PLATINUM',
    chartDisplayDivisor: 10,
  },
  {
    id: 'pld-xpdusd',
    label: 'PLD/XPDUSD_xp',
    moexLegs: ['PLD'],
    forexLeg: 'XPDUSD_xp',
  },
  {
    id: 'pld-xpdusd-fxpro',
    label: 'PLD/XPDUSD',
    moexLegs: ['PLD'],
    forexLeg: 'XPDUSD',
  },
  {
    id: 'pld-xpdusd-alfafx',
    label: 'PLD/ALFAFX:XPDUSD',
    moexLegs: ['PLD'],
    forexLeg: 'ALFAFX:XPDUSD',
  },
  {
    id: 'pld-xpdusd-bcsfx',
    label: 'PLD/BCSFX:XPDUSD',
    moexLegs: ['PLD'],
    forexLeg: 'BCSFX:XPDUSD',
  },
  {
    id: 'pld-hyperliquid-palladium',
    label: 'PLD/HYPERLIQUID:xyz:PALLADIUM',
    moexLegs: ['PLD'],
    forexLeg: 'HYPERLIQUID:xyz:PALLADIUM',
    chartDisplayDivisor: 10,
  },
  {
    id: 'ed-eurusd',
    label: 'ED/EURUSD_xp',
    moexLegs: ['ED'],
    forexLeg: 'EURUSD_xp',
  },
  {
    id: 'ed-hyperliquid-eur',
    label: 'ED/HYPERLIQUID:xyz:EUR',
    moexLegs: ['ED'],
    forexLeg: 'HYPERLIQUID:xyz:EUR',
    chartDisplayDivisor: 10,
  },
  {
    id: 'si-usdrub',
    label: 'SI/USDRUB',
    moexLegs: ['SI'],
    forexLeg: 'USDRUB',
  },
  {
    id: 'si-td-usd-rub',
    label: 'SI/TD:USD-RUB',
    moexLegs: ['SI'],
    forexLeg: 'TD:USD-RUB',
  },
  {
    id: 'si-cifra-usdt-rub',
    label: 'SI/CIFRA:USDT-RUB.IMEX',
    moexLegs: ['SI'],
    forexLeg: 'CIFRA:USDT-RUB.IMEX',
  },
  {
    id: 'si-alfafx-usdrub',
    label: 'SI/ALFAFX:USDRUB',
    moexLegs: ['SI'],
    forexLeg: 'ALFAFX:USDRUB',
  },
  {
    id: 'cny-alfafx-cnyrub',
    label: 'CNY/ALFAFX:CNYRUB',
    moexLegs: ['CNY'],
    forexLeg: 'ALFAFX:CNYRUB',
    chartDisplayDivisor: 10,
  },
  {
    id: 'cnyrub-tom-twelvedata-cny-rub',
    label: 'CNYRUB_TOM/TD:CNY-RUB',
    moexLegs: ['CNYRUB_TOM'],
    forexLeg: 'TD:CNY-RUB',
    chartDisplayDivisor: 10,
    spot: true,
  },
  {
    id: 'cnyrub-tom-alfafx-cnyrub',
    label: 'CNYRUB_TOM/ALFAFX:CNYRUB',
    moexLegs: ['CNYRUB_TOM'],
    forexLeg: 'ALFAFX:CNYRUB',
    chartDisplayDivisor: 10,
    spot: true,
  },
  {
    /** Фандосное золото: (GLDRUBF × 31.1 / USDRUBF) / FXPRO XAUUSD */
    id: 'gldrubf-usdrubf-xauusd',
    label: 'GLDRUBF/USDRUBF/XAUUSD',
    moexLegs: ['GLDRUBF', 'USDRUBF'],
    forexLeg: 'XAUUSD',
    mergeStepMultiples: [1, 31.1],
    chartDisplayDivisor: 10,
    spot: true,
  },
  {
    /** Фандосное золото: (GLDRUBF × 31.1 / USDRUBF) / HL GOLD — аналог FXPRO XAUUSD */
    id: 'gldrubf-usdrubf-hyperliquid-gold',
    label: 'GLDRUBF/USDRUBF/HYPERLIQUID:xyz:GOLD',
    moexLegs: ['GLDRUBF', 'USDRUBF'],
    forexLeg: 'HYPERLIQUID:xyz:GOLD',
    mergeStepMultiples: [1, 31.1],
    chartDisplayDivisor: 10,
    spot: true,
  },
  {
    /** Фандосное серебро: (SLVRUBF × 31.1 / USDRUBF) / FXPRO XAGUSD */
    id: 'slvrubf-usdrubf-xagusd',
    label: 'SLVRUBF/USDRUBF/XAGUSD',
    moexLegs: ['SLVRUBF', 'USDRUBF'],
    forexLeg: 'XAGUSD',
    mergeStepMultiples: [1, 31.1],
    chartDisplayDivisor: 10,
    spot: true,
  },
  {
    /** Фандосное серебро: (SLVRUBF / USDRUBF) / HL SILVER × 31.1 */
    id: 'slvrubf-usdrubf-hyperliquid-silver',
    label: 'SLVRUBF/USDRUBF/HYPERLIQUID:xyz:SILVER',
    moexLegs: ['SLVRUBF', 'USDRUBF'],
    forexLeg: 'HYPERLIQUID:xyz:SILVER',
    mergeStepMultiples: [1, 31.1],
    chartDisplayDivisor: 10,
    spot: true,
  },
  {
    /** Фандос ×31.1 / USDRUBF vs квартальный GOLD (GLDRUBF и USDRUBF без суффикса) */
    id: 'gldrubf-usdrubf-gold',
    label: 'GLDRUBF/USDRUBF/GOLD',
    moexLegs: ['GLDRUBF', 'USDRUBF', 'GOLD'],
    mergeStepMultiples: [1, 31.1],
    chartDisplayDivisor: 10,
  },
  {
    /** Фандос ×31.1 / USDRUBF vs квартальный SILV */
    id: 'slvrubf-usdrubf-silv',
    label: 'SLVRUBF/USDRUBF/SILV',
    moexLegs: ['SLVRUBF', 'USDRUBF', 'SILV'],
    mergeStepMultiples: [1, 31.1],
    chartDisplayDivisor: 10,
  },
  {
    /**
     * Фандосное золото в EUR: (GLDRUBF × 31.1 / EURRUBF) / XAUEUR_xp.
     * Last ×100×1000: cTrader XAUEUR_xp сырой (divisor 1000).
     */
    id: 'gldrubf-eurrubf-xaueur-xp',
    label: 'GLDRUBF/EURRUBF/XAUEUR_xp',
    moexLegs: ['GLDRUBF', 'EURRUBF'],
    forexLeg: 'XAUEUR_xp',
    mergeStepMultiples: [31.1, 100_000],
    chartDisplayDivisor: 10,
    spot: true,
  },
  {
    /**
     * Фандосное серебро в EUR: (SLVRUBF × 31.1 / EURRUBF) / XAGEUR_xp.
     * Last ×100×10: XAGEUR_xp divisor 10.
     */
    id: 'slvrubf-eurrubf-xageur-xp',
    label: 'SLVRUBF/EURRUBF/XAGEUR_xp',
    moexLegs: ['SLVRUBF', 'EURRUBF'],
    forexLeg: 'XAGEUR_xp',
    mergeStepMultiples: [31.1, 1_000],
    chartDisplayDivisor: 10,
    spot: true,
  },
  {
    /** GLDRUBF (₽/г) / USD-RUB / HL GOLD (USD/oz) — ×31.1 на последнем шаге */
    id: 'gldrubf-hyperliquid-gold-td-usd-rub',
    label: 'GLDRUBF/TD:USD-RUB/HYPERLIQUID:xyz:GOLD',
    moexLegs: ['GLDRUBF', 'TD:USD-RUB'],
    forexLeg: 'HYPERLIQUID:xyz:GOLD',
    mergeStepMultiples: [1, 31.1],
    chartDisplayDivisor: 10,
    spot: true,
  },
  {
    /** То же с AlfaForex USDRUB вместо Twelve Data */
    id: 'gldrubf-hyperliquid-gold-alfafx-usdrub',
    label: 'GLDRUBF/HYPERLIQUID:xyz:GOLD/ALFAFX:USDRUB',
    moexLegs: ['GLDRUBF', 'HYPERLIQUID:xyz:GOLD'],
    forexLeg: 'ALFAFX:USDRUB',
    mergeStepMultiples: [1, 31.1],
    chartDisplayDivisor: 10,
    spot: true,
  },
  {
    /** GLDRUBF / TD USD-RUB / Vantage XAUUSD — как HL-пара, золото с Vantage */
    id: 'gldrubf-vantage-xauusd-td-usd-rub',
    label: 'GLDRUBF/TD:USD-RUB/VANTAGE:XAUUSD',
    moexLegs: ['GLDRUBF', 'TD:USD-RUB'],
    forexLeg: 'VANTAGE:XAUUSD',
    mergeStepMultiples: [1, 31.1],
    chartDisplayDivisor: 10,
    spot: true,
  },
  {
    /** GLDRUBF / TD USD-RUB / XPBEE XAUUSD_xp — как HL/Vantage, золото с cTrader */
    id: 'gldrubf-xauusd-xp-td-usd-rub',
    label: 'GLDRUBF/TD:USD-RUB/XAUUSD_xp',
    moexLegs: ['GLDRUBF', 'TD:USD-RUB'],
    forexLeg: 'XAUUSD_xp',
    mergeStepMultiples: [1, 31.1],
    chartDisplayDivisor: 10,
    spot: true,
  },
  {
    /** SLVRUBF (₽/г) / USD-RUB / HL SILVER (USD/oz) — ×31.1 на последнем шаге */
    id: 'slvrubf-hyperliquid-silver-td-usd-rub',
    label: 'SLVRUBF/TD:USD-RUB/HYPERLIQUID:xyz:SILVER',
    moexLegs: ['SLVRUBF', 'TD:USD-RUB'],
    forexLeg: 'HYPERLIQUID:xyz:SILVER',
    mergeStepMultiples: [1, 31.1],
    chartDisplayDivisor: 10,
    spot: true,
  },
  {
    /** То же с AlfaForex USDRUB вместо Twelve Data */
    id: 'slvrubf-hyperliquid-silver-alfafx-usdrub',
    label: 'SLVRUBF/HYPERLIQUID:xyz:SILVER/ALFAFX:USDRUB',
    moexLegs: ['SLVRUBF', 'HYPERLIQUID:xyz:SILVER'],
    forexLeg: 'ALFAFX:USDRUB',
    mergeStepMultiples: [1, 31.1],
    chartDisplayDivisor: 10,
    spot: true,
  },
  {
    /** SLVRUBF / TD USD-RUB / Vantage XAGUSD — как HL-пара, серебро с Vantage */
    id: 'slvrubf-vantage-xagusd-td-usd-rub',
    label: 'SLVRUBF/TD:USD-RUB/VANTAGE:XAGUSD',
    moexLegs: ['SLVRUBF', 'TD:USD-RUB'],
    forexLeg: 'VANTAGE:XAGUSD',
    mergeStepMultiples: [1, 31.1],
    chartDisplayDivisor: 10,
    spot: true,
  },
  {
    /** SLVRUBF / TD USD-RUB / XPBEE XAGUSD_xp — как HL/Vantage, серебро с cTrader */
    id: 'slvrubf-xagusd-xp-td-usd-rub',
    label: 'SLVRUBF/TD:USD-RUB/XAGUSD_xp',
    moexLegs: ['SLVRUBF', 'TD:USD-RUB'],
    forexLeg: 'XAGUSD_xp',
    mergeStepMultiples: [1, 31.1],
    chartDisplayDivisor: 10,
    spot: true,
  },
  {
    id: 'alibaba-hyperliquid-baba',
    label: 'ALIBABA/HYPERLIQUID:xyz:BABA',
    moexLegs: ['ALIBABA'],
    forexLeg: 'HYPERLIQUID:xyz:BABA',
    chartDisplayDivisor: 10,
  },
  {
    /** Квартальный GAZR vs вечный GAZPF */
    id: 'gazr-gazpf',
    label: 'GAZR/GAZPF',
    moexLegs: ['GAZR', 'GAZPF'],
  },
  {
    /** Квартальный SBRF vs вечный SBERF */
    id: 'sbrf-sberf',
    label: 'SBRF/SBERF',
    moexLegs: ['SBRF', 'SBERF'],
  },
  {
    /** Квартальный MIX vs вечный IMOEXF */
    id: 'mix-imoexf',
    label: 'MIX/IMOEXF',
    moexLegs: ['MIX', 'IMOEXF'],
  },
  {
    /** Месячный BTC vs вечный BTCUSDF (контракт ≈ 0.001 BTC) */
    id: 'btc-btcusdf',
    label: 'BTC/BTCUSDF',
    moexLegs: ['BTC', 'BTCUSDF'],
    rollKind: 'month',
    chartDisplayDivisor: 10,
  },
  {
    /** Месячный ETH vs вечный ETHUSDF (контракт ≈ 0.01 ETH) */
    id: 'eth-ethusdf',
    label: 'ETH/ETHUSDF',
    moexLegs: ['ETH', 'ETHUSDF'],
    rollKind: 'month',
    chartDisplayDivisor: 10,
  },
  {
    /** Bybit BTCUSDT vs вечный MOEX BTCUSDF */
    id: 'bybit-btcusdt-btcusdf',
    label: 'BYBIT:BTCUSDT/BTCUSDF',
    moexLegs: ['BYBIT:BTCUSDT', 'BTCUSDF'],
    spot: true,
    chartDisplayDivisor: 10,
  },
  {
    /** Bybit ETHUSDT vs вечный MOEX ETHUSDF */
    id: 'bybit-ethusdt-ethusdf',
    label: 'BYBIT:ETHUSDT/ETHUSDF',
    moexLegs: ['BYBIT:ETHUSDT', 'ETHUSDF'],
    spot: true,
    chartDisplayDivisor: 10,
  },
  {
    /** Акции TQBR: обычка/преф Ростелекома (не фьючи RTKM-M.YY) */
    id: 'rtkm-rtkmp',
    label: 'RTKM/RTKMP',
    moexLegs: ['RTKM', 'RTKMP'],
    spot: true,
    chartDisplayDivisor: 10,
  },
  {
    /** Акции TQBR: обычка/преф Татнефти (не фьючи) */
    id: 'tatn-tatnp',
    label: 'TATN/TATNP',
    moexLegs: ['TATN', 'TATNP'],
    spot: true,
    chartDisplayDivisor: 10,
  },
  {
    /** Акции TQBR: обычка/преф Сбера (не фьючи SBERF) */
    id: 'sber-sberp',
    label: 'SBER/SBERP',
    moexLegs: ['SBER', 'SBERP'],
    spot: true,
    chartDisplayDivisor: 10,
  },
  {
    /** Акции TQBR: обычка/преф Мечела (не фьючи) */
    id: 'mtlr-mtlrp',
    label: 'MTLR/MTLRP',
    moexLegs: ['MTLR', 'MTLRP'],
    spot: true,
    chartDisplayDivisor: 10,
  },
  {
    /** Акции TQBR: обычка/преф Башнефти (не фьючи) */
    id: 'bane-banep',
    label: 'BANE/BANEP',
    moexLegs: ['BANE', 'BANEP'],
    spot: true,
    chartDisplayDivisor: 10,
  },
  {
    id: 'br-brnusd',
    label: 'BR/BRNUSD_xp',
    moexLegs: ['BR'],
    forexLeg: 'BRNUSD_xp',
    rollKind: 'month',
  },
  {
    id: 'br-brent-fxpro',
    label: 'BR/BRENT',
    moexLegs: ['BR'],
    forexLeg: 'BRENT',
    rollKind: 'month',
  },
  {
    id: 'br-hyperliquid-brentoil',
    label: 'BR/HYPERLIQUID:xyz:BRENTOIL',
    moexLegs: ['BR'],
    forexLeg: 'HYPERLIQUID:xyz:BRENTOIL',
    rollKind: 'month',
    chartDisplayDivisor: 10,
  },
  {
    /** Binance USD-M: WTI (CL) / Brent (BZ) перпы */
    id: 'binance-clusdt-bzusdt',
    label: 'BINANCE:CLUSDT/BINANCE:BZUSDT',
    moexLegs: ['BINANCE:CLUSDT', 'BINANCE:BZUSDT'],
    spot: true,
    chartDisplayDivisor: 10,
  },
  {
    /** Bybit / Binance: Brent (BZ) перпы */
    id: 'bybit-bzusdt-binance-bzusdt',
    label: 'BYBIT:BZUSDT/BINANCE:BZUSDT',
    moexLegs: ['BYBIT:BZUSDT', 'BINANCE:BZUSDT'],
    spot: true,
    chartDisplayDivisor: 10,
  },
  {
    /** Bybit / Aster: Brent (BZ) перпы */
    id: 'bybit-bzusdt-aster-bzusdt',
    label: 'BYBIT:BZUSDT/ASTER:BZUSDT',
    moexLegs: ['BYBIT:BZUSDT', 'ASTER:BZUSDT'],
    spot: true,
    chartDisplayDivisor: 10,
  },
  {
    /** Bybit / Hotcoin: Brent (BZ) перпы */
    id: 'bybit-bzusdt-hotcoin-bzusdt',
    label: 'BYBIT:BZUSDT/HOTCOIN:BZUSDT',
    moexLegs: ['BYBIT:BZUSDT', 'HOTCOIN:BZUSDT'],
    spot: true,
    chartDisplayDivisor: 10,
  },
  {
    /** Gate / OKX: Brent (BZ) перпы (контракт 0.01 барреля) */
    id: 'gate-bzusdt-okx-bzusdt',
    label: 'GATEIO:BZ_USDT/OKX:BZ-USDT-SWAP',
    moexLegs: ['GATEIO:BZ_USDT', 'OKX:BZ-USDT-SWAP'],
    spot: true,
    chartDisplayDivisor: 10,
  },
  {
    /** BloFin / Gate: Brent (BZ) перпы (контракт 0.01 барреля) */
    id: 'blofin-bzusdt-gate-bzusdt',
    label: 'BLOFIN:BZ-USDT/GATEIO:BZ_USDT',
    moexLegs: ['BLOFIN:BZ-USDT', 'GATEIO:BZ_USDT'],
    spot: true,
    chartDisplayDivisor: 10,
  },
  {
    id: 'ng-ngcusd',
    label: 'NG/NGCUSD_xp',
    moexLegs: ['NG'],
    forexLeg: 'NGCUSD_xp',
    rollKind: 'month',
  },
  {
    id: 'ng-hyperliquid-natgas',
    label: 'NG/HYPERLIQUID:xyz:NATGAS',
    moexLegs: ['NG'],
    forexLeg: 'HYPERLIQUID:xyz:NATGAS',
    rollKind: 'month',
    chartDisplayDivisor: 10,
  },
];

/** true, если шаблон с месячным роллом (нефть/газ) */
export function isBacktestingMonthlyTemplate(template: BacktestingPairTemplate | null): boolean {
  return template?.rollKind === 'month';
}

/** Кварталы/месяцы шаблона (для spot — календарные кварталы для сегментов «все контракты») */
export function getBacktestingTemplateQuarterLabels(template: BacktestingPairTemplate): readonly string[] {
  if (template.spot) {
    return BACKTESTING_QUARTER_LABELS;
  }
  if (template.quarters != null) {
    return template.quarters;
  }
  return isBacktestingMonthlyTemplate(template) ? BACKTESTING_MONTH_LABELS : BACKTESTING_QUARTER_LABELS;
}

/** Кварталы шаблона от раннего к позднему (полный список, включая отложенный) */
export function getBacktestingTemplateQuartersOldestFirst(templateId: string): string[] {
  const template = getBacktestingPairTemplateById(templateId);
  if (template == null) {
    return [...BACKTESTING_QUARTER_LABELS];
  }
  return [...getBacktestingTemplateQuarterLabels(template)];
}

/** Кварталы шаблона от нового к старому (полный список) */
export function getBacktestingTemplateQuartersNewestFirst(templateId: string): string[] {
  return getBacktestingTemplateQuartersOldestFirst(templateId).reverse();
}

/** Сравнение ярлыков `M.YY` (−1 / 0 / 1). */
export function compareBacktestingQuarterLabels(a: string, b: string): number {
  const parse = (label: string): { month: number; year: number } | null => {
    const match = label.trim().match(/^(\d{1,2})\.(\d{2})$/);
    if (!match) {
      return null;
    }
    return { month: Number(match[1]), year: 2000 + Number(match[2]) };
  };
  const left = parse(a);
  const right = parse(b);
  if (left == null || right == null) {
    return a.localeCompare(b);
  }
  if (left.year !== right.year) {
    return left.year - right.year;
  }
  return left.month - right.month;
}

/**
 * Ближайший текущий/предстоящий квартал (3/6/9/12).
 * На 2026-09-22 → 9.26.
 */
export function resolveBacktestingCurrentQuarterLabel(now: Date = new Date()): string {
  const month = now.getMonth() + 1;
  const year = now.getFullYear();
  const quarters = [3, 6, 9, 12];
  for (const q of quarters) {
    if (month <= q) {
      return `${q}.${String(year).slice(2)}`;
    }
  }
  return `3.${String(year + 1).slice(2)}`;
}

/** Следующий квартал после ярлыка: 9.26 → 12.26 → 3.27. */
export function stepBacktestingQuarterLabelForward(label: string): string {
  const match = label.trim().match(/^(\d{1,2})\.(\d{2})$/);
  if (!match) {
    return label;
  }
  let month = Number(match[1]);
  let year = 2000 + Number(match[2]);
  month += 3;
  if (month > 12) {
    month -= 12;
    year += 1;
  }
  return `${month}.${String(year).slice(2)}`;
}

/**
 * Календарное окно бэктеста для ярлыка M.YY уже началось?
 * Синтетическая экспирация — 15-е число месяца, окно = rangeMonths до неё
 * (как у resolveBacktestingSpotQuarterDateRange).
 */
function hasBacktestingLabelWindowStarted(
  label: string,
  rangeMonths: number,
  now: Date = new Date(),
): boolean {
  const match = label.trim().match(/^(\d{1,2})\.(\d{2})$/);
  if (match == null) {
    return false;
  }
  const month = Number(match[1]);
  const yearSuffix = Number(match[2]);
  if (!Number.isFinite(month) || month < 1 || month > 12 || !Number.isFinite(yearSuffix)) {
    return false;
  }

  const expiry = new Date(2000 + yearSuffix, month - 1, 15);
  const from = new Date(expiry);
  from.setMonth(from.getMonth() - rangeMonths);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return from.getTime() <= today.getTime();
}

/**
 * Макс. квартал для режима «все контракты»: текущий фронт + следующий,
 * но только если 3-месячное окно следующего уже началось.
 * Иначе в октябре при фронте 12.26 ошибочно брали ещё не стартовавший 3.27.
 */
export function resolveBacktestingAllContractsMaxQuarterLabel(now: Date = new Date()): string {
  const front = resolveBacktestingCurrentQuarterLabel(now);
  const next = stepBacktestingQuarterLabelForward(front);
  // 3 — BACKTESTING_QUARTER_RANGE_MONTHS (не импортируем: цикл с quarter-range)
  if (hasBacktestingLabelWindowStarted(next, 3, now)) {
    return next;
  }
  return front;
}

/** Текущий месячный ярлык (10.26 на октябрь 2026). */
export function resolveBacktestingCurrentMonthLabel(now: Date = new Date()): string {
  const month = now.getMonth() + 1;
  const year = now.getFullYear();
  return `${month}.${String(year).slice(2)}`;
}

/** Следующий месяц после ярлыка: 10.26 → 11.26 → 12.26 → 1.27. */
export function stepBacktestingMonthLabelForward(label: string): string {
  const match = label.trim().match(/^(\d{1,2})\.(\d{2})$/);
  if (!match) {
    return label;
  }
  let month = Number(match[1]);
  let year = 2000 + Number(match[2]);
  month += 1;
  if (month > 12) {
    month = 1;
    year += 1;
  }
  return `${month}.${String(year).slice(2)}`;
}

/**
 * Макс. ярлык контракта для «все контракты» с учётом rollKind шаблона.
 * Квартал: фронт + следующий (если окно уже началось); месяц: фронт + 1 месяц.
 */
export function resolveBacktestingAllContractsMaxContractLabel(
  templateId: string,
  now: Date = new Date(),
): string {
  const template = getBacktestingPairTemplateById(templateId);
  if (isBacktestingMonthlyTemplate(template)) {
    return stepBacktestingMonthLabelForward(resolveBacktestingCurrentMonthLabel(now));
  }
  return resolveBacktestingAllContractsMaxQuarterLabel(now);
}

/**
 * Кварталы/месяцы для «все контракты»: без отложенного будущего контракта.
 */
export function getBacktestingAllContractsQuartersOldestFirst(
  templateId: string,
  now: Date = new Date(),
): string[] {
  const maxLabel = resolveBacktestingAllContractsMaxContractLabel(templateId, now);
  return getBacktestingTemplateQuartersOldestFirst(templateId).filter(
    (quarter) => compareBacktestingQuarterLabels(quarter, maxLabel) <= 0,
  );
}

/** Кварталы «все контракты» от нового к старому */
export function getBacktestingAllContractsQuartersNewestFirst(
  templateId: string,
  now: Date = new Date(),
): string[] {
  return getBacktestingAllContractsQuartersOldestFirst(templateId, now).reverse();
}

/** Шаблон по id */
export function getBacktestingPairTemplateById(templateId: string): BacktestingPairTemplate | null {
  return BACKTESTING_PAIR_TEMPLATES.find((template) => template.id === templateId) ?? null;
}

/** true, если шаблон спотовый (без квартальных контрактов) */
export function isBacktestingSpotTemplate(template: BacktestingPairTemplate | null): boolean {
  return template?.spot === true;
}

/** true, если шаблон квартальный */
export function isBacktestingQuarterlyTemplate(template: BacktestingPairTemplate | null): boolean {
  return template != null && !isBacktestingSpotTemplate(template);
}

/**
 * MOEX-нога без квартального суффикса: фиксинги *RUBF, именованные вечные (SBERF/GAZPF),
 * CETS, TD/CEX в moexLegs. Нужно для GLDRUBF/USDRUBF/GOLD-M.YY и GAZR/GAZPF — роллится только квартал.
 */
export function isBacktestingSpotMoexLegSymbol(leg: string): boolean {
  const u = leg.trim().toUpperCase();
  if (!u) return false;
  if (u.endsWith('RUBF')) return true;
  if (isMoexNamedPerpetualTicker(u)) return true;
  if (u.includes(':')) return true;
  if (u === 'CNYRUB_TOM' || u === 'CNY000000TOD' || u === 'GLDRUB_TOM') return true;
  if (
    u === 'RTKM' ||
    u === 'RTKMP' ||
    u === 'TATN' ||
    u === 'TATNP' ||
    u === 'SBER' ||
    u === 'SBERP' ||
    u === 'MTLR' ||
    u === 'MTLRP' ||
    u === 'BANE' ||
    u === 'BANEP'
  ) {
    return true;
  }
  return false;
}

/** Собирает ноги шаблона (с кварталом или без) */
function buildTemplateLegs(template: BacktestingPairTemplate, quarter: string | null): BacktestingLeg[] {
  const moexLegs: BacktestingLeg[] = template.moexLegs.map((leg) => {
    const attachQuarter =
      quarter != null && !template.spot && !isBacktestingSpotMoexLegSymbol(leg);
    const symbol = attachQuarter ? `${leg}-${quarter}` : leg;
    return { symbol, label: symbol };
  });
  if (template.forexLeg == null || template.forexLeg === '') {
    return moexLegs;
  }
  const forexLabel =
    template.forexLeg === 'TD:CNY-RUB' ? 'TD:CNY/RUB' : template.forexLeg;
  const forexLeg: BacktestingLeg = { symbol: template.forexLeg, label: forexLabel };
  return template.forexFirst ? [forexLeg, ...moexLegs] : [...moexLegs, forexLeg];
}

/** Собирает пару из шаблона и квартала (для spot квартал игнорируется) */
export function buildBacktestingPairFromTemplate(
  templateId: string,
  quarter: string,
): BacktestingPairConfig | null {
  const template = getBacktestingPairTemplateById(templateId);
  if (template == null) {
    return null;
  }

  if (template.spot) {
    const legs = buildTemplateLegs(template, null);
    return {
      id: template.id,
      label: template.label,
      legs,
      chartDisplayDivisor: template.chartDisplayDivisor,
      ...(template.mergeStepMultiples != null ? { mergeStepMultiples: [...template.mergeStepMultiples] } : {}),
    };
  }

  const suffix = quarterToIdSuffix(quarter);
  const legs = buildTemplateLegs(template, quarter);

  return {
    id: `${templateId}-${suffix}`,
    label: legs.map((leg) => leg.symbol).join('/'),
    legs,
    chartDisplayDivisor: template.chartDisplayDivisor,
    ...(template.mergeStepMultiples != null ? { mergeStepMultiples: [...template.mergeStepMultiples] } : {}),
  };
}

function buildQuarterSpreadPairs(): BacktestingPairConfig[] {
  const pairs: BacktestingPairConfig[] = [];

  for (const template of BACKTESTING_PAIR_TEMPLATES) {
    if (template.spot) {
      continue;
    }
    for (const quarter of getBacktestingTemplateQuarterLabels(template)) {
      const pair = buildBacktestingPairFromTemplate(template.id, quarter);
      if (pair != null) {
        pairs.push(pair);
      }
    }
  }

  return pairs;
}

/** Спот-пары из шаблонов (CNYRUB_TOM/TD и т.п.) */
function buildSpotPairsFromTemplates(): BacktestingPairConfig[] {
  const pairs: BacktestingPairConfig[] = [];
  for (const template of BACKTESTING_PAIR_TEMPLATES) {
    if (!template.spot) {
      continue;
    }
    const pair = buildBacktestingPairFromTemplate(template.id, '');
    if (pair != null) {
      pairs.push(pair);
    }
  }
  return pairs;
}

/** Постоянные пары (*RUBF / фиксированные экспирации) без квартального шаблона */
export const BACKTESTING_PERPETUAL_PAIRS: BacktestingPairConfig[] = [
  {
    /** USDRUBF/CNYRUBF без форекса (кросс ×1000) */
    id: 'usdrubf-cnyrubf',
    label: 'USDRUBF/CNYRUBF',
    legs: [
      { symbol: 'USDRUBF', label: 'USDRUBF' },
      { symbol: 'CNYRUBF', label: 'CNYRUBF' },
    ],
    chartDisplayDivisor: 10,
  },
  {
    id: 'usdrubf-cnyrubf-usdcnh',
    label: 'USDRUBF/CNYRUBF/USDCNH_xp',
    legs: [
      { symbol: 'USDRUBF', label: 'USDRUBF' },
      { symbol: 'CNYRUBF', label: 'CNYRUBF' },
      { symbol: 'USDCNH_xp', label: 'USDCNH_xp' },
    ],
    chartDisplayDivisor: 10,
  },
  {
    /** USDRUBF / спот CETS / FXPRO USDCNH — как USDRUBF/CNYRUBF/USDCNH_xp, но TOM + межбанк FXPRO */
    id: 'usdrubf-cnyrub-tom-fxpro-usdcnh',
    label: 'USDRUBF/CNYRUB_TOM/FXPRO:USDCNH',
    legs: [
      { symbol: 'USDRUBF', label: 'USDRUBF' },
      { symbol: 'CNYRUB_TOM', label: 'CNYRUB_TOM' },
      { symbol: 'FXPRO:USDCNH', label: 'FXPRO:USDCNH' },
    ],
    chartDisplayDivisor: 10,
  },
  {
    /** EURRUBF/CNYRUBF без форекса (кросс ×1000) */
    id: 'eurrubf-cnyrubf',
    label: 'EURRUBF/CNYRUBF',
    legs: [
      { symbol: 'EURRUBF', label: 'EURRUBF' },
      { symbol: 'CNYRUBF', label: 'CNYRUBF' },
    ],
    chartDisplayDivisor: 10,
  },
  {
    id: 'eurrubf-cnyrubf-eurcnh',
    label: 'EURRUBF/CNYRUBF/EURCNH_xp',
    legs: [
      { symbol: 'EURRUBF', label: 'EURRUBF' },
      { symbol: 'CNYRUBF', label: 'CNYRUBF' },
      { symbol: 'EURCNH_xp', label: 'EURCNH_xp' },
    ],
    chartDisplayDivisor: 10,
  },
  {
    /** MOEX COCOA (₽/кг) / SI / FXPRO Cocoa — ноги с разными экспирациями */
    id: 'cocoa-si-cocoa-u26',
    label: 'COCOA-8.26/SI-9.26/#Cocoa_U26',
    legs: [
      { symbol: 'COCOA-8.26', label: 'COCOA-8.26' },
      { symbol: 'SI-9.26', label: 'SI-9.26' },
      { symbol: '#Cocoa_U26', label: '#Cocoa_U26' },
    ],
    chartDisplayDivisor: 10,
  },
  {
    /** CNYRUBF / AlfaForex CNYRUB — вечный юань vs Alfa, как CNYRUB_TOM/ALFAFX:CNYRUB */
    id: 'cnyrubf-alfafx-cnyrub',
    label: 'CNYRUBF/ALFAFX:CNYRUB',
    legs: [
      { symbol: 'CNYRUBF', label: 'CNYRUBF' },
      { symbol: 'ALFAFX:CNYRUB', label: 'ALFAFX:CNYRUB' },
    ],
    chartDisplayDivisor: 10,
  },
  {
    /** CNYRUBF / CNYRUB_TOM — вечный юань vs спот CETS (оба лота 1000 CNY) */
    id: 'cnyrubf-cnyrub-tom',
    label: 'CNYRUBF/CNYRUB_TOM',
    legs: [
      { symbol: 'CNYRUBF', label: 'CNYRUBF' },
      { symbol: 'CNYRUB_TOM', label: 'CNYRUB_TOM' },
    ],
    chartDisplayDivisor: 10,
  },
  {
    /** GLDRUBF / GLDRUB_TOM — вечное золото vs спот CETS (оба ₽/г) */
    id: 'gldrubf-gldrub-tom',
    label: 'GLDRUBF/GLDRUB_TOM',
    legs: [
      { symbol: 'GLDRUBF', label: 'GLDRUBF' },
      { symbol: 'GLDRUB_TOM', label: 'GLDRUB_TOM' },
    ],
    chartDisplayDivisor: 10,
  },
  {
    /**
     * GLDRUBF×31.1 / gold / USDCNH(×10) / CNY → last ×1000, ось ÷10 → ~100.
     * Без ×1000 ratio≈0.1 и бектест не входит.
     */
    id: 'gldrubf-fxpro-xauusd-usdcnh-cnyrubf',
    label: 'GLDRUBF/FXPRO:XAUUSD/FXPRO:USDCNH/CNYRUBF',
    legs: [
      { symbol: 'GLDRUBF', label: 'GLDRUBF' },
      { symbol: 'FXPRO:XAUUSD', label: 'FXPRO:XAUUSD' },
      { symbol: 'FXPRO:USDCNH', label: 'FXPRO:USDCNH' },
      { symbol: 'CNYRUBF', label: 'CNYRUBF' },
    ],
    mergeStepMultiples: [31.1, 1, 1000],
    chartDisplayDivisor: 10,
  },
  {
    /** То же с Hyperliquid GOLD вместо FXPRO XAUUSD */
    id: 'gldrubf-hyperliquid-gold-usdcnh-cnyrubf',
    label: 'GLDRUBF/HYPERLIQUID:xyz:GOLD/FXPRO:USDCNH/CNYRUBF',
    legs: [
      { symbol: 'GLDRUBF', label: 'GLDRUBF' },
      { symbol: 'HYPERLIQUID:xyz:GOLD', label: 'HYPERLIQUID:xyz:GOLD' },
      { symbol: 'FXPRO:USDCNH', label: 'FXPRO:USDCNH' },
      { symbol: 'CNYRUBF', label: 'CNYRUBF' },
    ],
    mergeStepMultiples: [31.1, 1, 1000],
    chartDisplayDivisor: 10,
  },
  {
    /** То же с CNYRUB_TOM вместо CNYRUBF */
    id: 'gldrubf-fxpro-xauusd-usdcnh-cnyrub-tom',
    label: 'GLDRUBF/FXPRO:XAUUSD/FXPRO:USDCNH/CNYRUB_TOM',
    legs: [
      { symbol: 'GLDRUBF', label: 'GLDRUBF' },
      { symbol: 'FXPRO:XAUUSD', label: 'FXPRO:XAUUSD' },
      { symbol: 'FXPRO:USDCNH', label: 'FXPRO:USDCNH' },
      { symbol: 'CNYRUB_TOM', label: 'CNYRUB_TOM' },
    ],
    mergeStepMultiples: [31.1, 1, 1000],
    chartDisplayDivisor: 10,
  },
  {
    /** HL GOLD + CNYRUB_TOM */
    id: 'gldrubf-hyperliquid-gold-usdcnh-cnyrub-tom',
    label: 'GLDRUBF/HYPERLIQUID:xyz:GOLD/FXPRO:USDCNH/CNYRUB_TOM',
    legs: [
      { symbol: 'GLDRUBF', label: 'GLDRUBF' },
      { symbol: 'HYPERLIQUID:xyz:GOLD', label: 'HYPERLIQUID:xyz:GOLD' },
      { symbol: 'FXPRO:USDCNH', label: 'FXPRO:USDCNH' },
      { symbol: 'CNYRUB_TOM', label: 'CNYRUB_TOM' },
    ],
    mergeStepMultiples: [31.1, 1, 1000],
    chartDisplayDivisor: 10,
  },
  {
    /**
     * Золото/серебро фандос vs FXPRO: (GLDRUBF/XAU) / (SLVRUBF/XAG) × 100.
     * Склейка парных базисов, не 4 последовательных деления.
     */
    id: 'gldrubf-fxpro-xauusd-slvrubf-fxpro-xagusd',
    label: 'GLDRUBF/FXPRO:XAUUSD/SLVRUBF/FXPRO:XAGUSD',
    legs: [
      { symbol: 'GLDRUBF', label: 'GLDRUBF' },
      { symbol: 'FXPRO:XAUUSD', label: 'FXPRO:XAUUSD' },
      { symbol: 'SLVRUBF', label: 'SLVRUBF' },
      { symbol: 'FXPRO:XAGUSD', label: 'FXPRO:XAGUSD' },
    ],
    mergeStepMultiples: [1, 1, 100],
    chartDisplayDivisor: 10,
  },
  {
    /** То же с Hyperliquid GOLD/SILVER вместо FXPRO */
    id: 'gldrubf-hyperliquid-gold-slvrubf-hyperliquid-silver',
    label: 'GLDRUBF/HYPERLIQUID:xyz:GOLD/SLVRUBF/HYPERLIQUID:xyz:SILVER',
    legs: [
      { symbol: 'GLDRUBF', label: 'GLDRUBF' },
      { symbol: 'HYPERLIQUID:xyz:GOLD', label: 'HYPERLIQUID:xyz:GOLD' },
      { symbol: 'SLVRUBF', label: 'SLVRUBF' },
      { symbol: 'HYPERLIQUID:xyz:SILVER', label: 'HYPERLIQUID:xyz:SILVER' },
    ],
    mergeStepMultiples: [1, 1, 100],
    chartDisplayDivisor: 10,
  },
];

/** Доступные пары для бектестинга */
export const BACKTESTING_PAIRS: BacktestingPairConfig[] = [
  ...buildQuarterSpreadPairs(),
  ...buildSpotPairsFromTemplates(),
  ...BACKTESTING_PERPETUAL_PAIRS,
];

/** Нормализует id пары (миграция старых id) */
export function normalizeBacktestingPairId(pairId: string): string {
  return BACKTESTING_LEGACY_PAIR_ID_MAP[pairId] ?? pairId;
}

/** Варианты таймфрейма */
export const BACKTESTING_TIMEFRAMES: { value: BacktestingTimeframe; label: string }[] = [
  { value: '5m', label: '5 мин' },
  { value: '15m', label: '15 мин' },
  { value: '1h', label: '1 час' },
];

/** Пара по id или первая из списка */
export function getBacktestingPairById(pairId: string): BacktestingPairConfig {
  const normalizedId = normalizeBacktestingPairId(pairId);
  return BACKTESTING_PAIRS.find((pair) => pair.id === normalizedId) ?? BACKTESTING_PAIRS[0];
}

/** Результат разбора выбранной пары */
export interface BacktestingPairSelection {
  /** Id шаблона (для квартальных пар) */
  pairTemplateId: string | null;
  /** Квартал (для режима одного контракта) */
  quarter: string | null;
  /** Режим «все контракты» */
  allContracts: boolean;
}

/** Кварталы от нового к старому */
export function getBacktestingQuartersNewestFirst(): string[] {
  return [...BACKTESTING_QUARTER_LABELS].reverse();
}

/** Кварталы от раннего к текущему */
export function getBacktestingQuartersOldestFirst(): string[] {
  return [...BACKTESTING_QUARTER_LABELS];
}

/** Ключ объёма ноги без квартала (SI-6.26 → SI, USDCNH_xp → USDCNH_xp) */
export function getBacktestingLegAmountKey(symbol: string): string {
  const quarterMatch = symbol.match(MOEX_QUARTERLY_LEG_REGEX);
  if (quarterMatch) {
    return quarterMatch[1]!;
  }
  return symbol;
}

/** Квартал контракта из символа MOEX-ноги (SI-6.26 → 6.26) */
export function getBacktestingLegContractQuarter(symbol: string): string | null {
  const quarterMatch = symbol.match(MOEX_QUARTERLY_LEG_REGEX);
  return quarterMatch?.[2] ?? null;
}

/** Ноги шаблона для полей ввода объёма */
export function getBacktestingTemplateLegs(template: BacktestingPairTemplate): BacktestingLeg[] {
  return buildTemplateLegs(template, null);
}

/** Пункт селекта «Спред» (шаблон или perpetual) */
export interface BacktestingSpreadSelectOption {
  /** Id шаблона или perpetual-пары */
  id: string;
  /** Подпись */
  label: string;
}

/** Опции селекта спреда: шаблоны + perpetual без дублей */
export function getBacktestingSpreadSelectOptions(): BacktestingSpreadSelectOption[] {
  const options: BacktestingSpreadSelectOption[] = BACKTESTING_PAIR_TEMPLATES.map((template) => ({
    id: template.id,
    label: template.label,
  }));
  const templateIds = new Set(options.map((item) => item.id));
  for (const pair of BACKTESTING_PERPETUAL_PAIRS) {
    if (templateIds.has(pair.id)) {
      continue;
    }
    options.push({ id: pair.id, label: pair.label });
  }
  return options;
}

/** true, если id — perpetual-пара без квартального шаблона */
export function isBacktestingPerpetualPairId(pairId: string): boolean {
  return BACKTESTING_PERPETUAL_PAIRS.some((pair) => pair.id === pairId);
}

/**
 * Id для селекта «Спред» по текущему pairId / режиму.
 * Для квартальных пар — templateId; для spot/perpetual — сам id.
 */
export function resolveBacktestingSpreadSelectValue(
  pairId: string,
  runMode: BacktestingRunMode = 'contract',
): string {
  const selection = parseBacktestingPairSelection(pairId, runMode);
  if (selection.pairTemplateId != null) {
    return selection.pairTemplateId;
  }
  if (isBacktestingPerpetualPairId(pairId)) {
    return pairId;
  }
  const normalized = normalizeBacktestingPairId(pairId);
  if (isBacktestingPerpetualPairId(normalized)) {
    return normalized;
  }
  return pairId || DEFAULT_BACKTESTING_PAIR_TEMPLATE_ID;
}

/** Нужен ли селект контракта (квартал/месяц) */
export function shouldShowBacktestingContractSelect(
  spreadId: string,
  runMode: BacktestingRunMode,
): boolean {
  if (runMode !== 'contract') {
    return false;
  }
  if (isBacktestingPerpetualPairId(spreadId)) {
    return false;
  }
  const template = getBacktestingPairTemplateById(spreadId);
  return isBacktestingQuarterlyTemplate(template);
}

/**
 * Собирает pairId при смене спреда.
 * Сохраняет текущий квартал, если он есть у нового шаблона; иначе — ближайший актуальный.
 */
export function resolveBacktestingPairIdOnSpreadChange(
  spreadId: string,
  runMode: BacktestingRunMode,
  currentPairId: string,
): string {
  if (isBacktestingPerpetualPairId(spreadId)) {
    return spreadId;
  }

  const template = getBacktestingPairTemplateById(spreadId);
  if (template == null) {
    return spreadId;
  }

  if (runMode === 'all-contracts' || isBacktestingSpotTemplate(template)) {
    return spreadId;
  }

  const selection = parseBacktestingPairSelection(currentPairId, 'contract');
  const quarters = getBacktestingTemplateQuarterLabels(template);
  let quarter = selection.quarter;
  if (quarter == null || !quarters.includes(quarter)) {
    quarter =
      getBacktestingAllContractsQuartersNewestFirst(spreadId)[0] ??
      quarters[quarters.length - 1] ??
      '6.26';
  }

  return buildBacktestingPairFromTemplate(spreadId, quarter)?.id ?? spreadId;
}

/** Собирает pairId при смене квартала/месяца в режиме одного контракта */
export function resolveBacktestingPairIdOnContractChange(spreadId: string, quarter: string): string {
  if (isBacktestingPerpetualPairId(spreadId) || !quarter.trim()) {
    return spreadId;
  }
  return buildBacktestingPairFromTemplate(spreadId, quarter)?.id ?? spreadId;
}

/** Разбирает id пары или шаблона на режим и компоненты */
export function parseBacktestingPairSelection(pairId: string, runMode: BacktestingRunMode = 'contract'): BacktestingPairSelection {
  if (runMode === 'all-contracts') {
    const template = getBacktestingPairTemplateById(pairId);
    if (template != null) {
      return {
        pairTemplateId: template.id,
        quarter: null,
        allContracts: true,
      };
    }
  }

  const spotTemplate = getBacktestingPairTemplateById(pairId);
  if (isBacktestingSpotTemplate(spotTemplate)) {
    return {
      pairTemplateId: pairId,
      quarter: null,
      allContracts: false,
    };
  }

  for (const template of BACKTESTING_PAIR_TEMPLATES) {
    if (template.spot) {
      continue;
    }
    for (const quarter of getBacktestingTemplateQuarterLabels(template)) {
      const suffix = quarterToIdSuffix(quarter);
      if (pairId === `${template.id}-${suffix}`) {
        return {
          pairTemplateId: template.id,
          quarter,
          allContracts: false,
        };
      }
    }
  }

  return {
    pairTemplateId: null,
    quarter: null,
    allContracts: false,
  };
}
