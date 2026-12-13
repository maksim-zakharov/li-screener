/** Строка финреза из хаба finrez → FinRez */
export interface CassandraHubFinRez {
  /** Board */
  br: number;
  /** Торговый счёт (00494) */
  ta: string;
  /** Валюта */
  cu: string;
  /** Финрез / результат */
  rz: number;
  /** Комиссия */
  cm: number;
  /** Маржа */
  mr: number;
  /** Использованная маржа */
  mru: number;
  /** Просадка / drawdown */
  dd: number;
  /** Всего средств */
  tf: number;
  /** Доступно */
  af: number;
  /** Подпись секции */
  dn: string;
}
