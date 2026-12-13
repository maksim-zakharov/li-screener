/** Позиция из хаба Positions */
export interface CassandraHubPosition {
  /** UUID позиции */
  id: string;
  /** Счёт (часто с ведущими нулями, напр. 00494) */
  ac: string;
  /** Символ с board (SBER@TQBR) */
  s: string;
  /** Короткий тикер */
  sn: string;
  /** Цена */
  p: number;
  /** Объём (лоты/шт.) */
  v: number;
  /** Направление: 0 — long, 1 — short */
  d: number;
}

/** Флаг в OrderBookPositions */
export interface CassandraHubFlagPosition {
  /** Цена в шагах/копейках */
  p: number;
  /** fdl */
  fdl: number;
  /** Объём */
  v: number;
}

/** Позиция из хаба OrderBookPositions */
export interface CassandraHubOrderBookPosition {
  /** UUID позиции */
  id: string;
  /** Счёт */
  ac: string;
  /** Символ с board */
  s: string;
  /** Короткий тикер */
  sn: string;
  /** Цена fill / шаг */
  pf: number;
  /** Цена display */
  pd: number;
  /** Цена limit? */
  pl: number;
  /** Объём */
  v: number;
  /** Направление */
  d: number;
  /** Флаги */
  flagPositions: CassandraHubFlagPosition[];
}

/** Ответ negotiate SignalR */
export interface CassandraNegotiateResponse {
  /** Токен для query id= */
  connectionToken?: string;
  /** Id соединения (без secret) */
  connectionId?: string;
  /** Версия negotiate */
  negotiateVersion?: number;
  /** Ошибка */
  error?: string;
}

/** Кадр Invocation SignalR JSON protocol */
export interface CassandraSignalrInvocation {
  /** Тип 1 = Invocation */
  type: number;
  /** Имя метода хаба */
  target?: string;
  /** Аргументы */
  arguments?: unknown[];
}
