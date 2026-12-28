/** Заявка из хаба Order */
export interface CassandraHubOrder {
  /** UUID заявки */
  id: string;
  /** Email пользователя */
  userId: string;
  /** Personal code */
  personalCode: string;
  /** Торговый счёт (00494) */
  tradeAccount: string;
  /** Board */
  board: number;
  /** Символ с board (SBER@TQBR) */
  securityId: string;
  /** Короткий тикер / ISIN-код */
  secIsin: string;
  /** Пользовательский номер заявки */
  numberUserOrderId: number;
  /** Биржевой id */
  exchangeOrderId: string;
  /** Сторона: 0 — buy, 1 — sell */
  side: number;
  /** Цена в шагах (нужно / 10^decimals) */
  priceOrder: number;
  /** Активный остаток */
  volumeActive: number;
  /** Статус/ошибка текстом */
  error: string;
  /** Начальный объём */
  volumeInitial: number;
  /** Исполнено */
  volumeExecuted: number;
  /** Число знаков цены */
  decimals: number;
  /** Код состояния */
  state: number;
  /** Время создания */
  timeCreate: string;
  /** Round-trip */
  timeRoundTrip: string;
  /** Время исполнения */
  timeDone: string;
  /** Время отмены */
  timeCancel: string;
}

/** Агрегат GroupOrders */
export interface CassandraHubGroupOrder {
  /** Email */
  email: string;
  /** Символ */
  securityId: string;
  /** Сторона */
  side: number;
  /** Объём */
  volume: number;
  /** Цена в шагах */
  price: number;
  /** Счёт */
  tradeAccount: string;
  /** Decimals */
  decimals: number;
}

/** RoundTrip latency */
export interface CassandraHubRoundTrip {
  /** Длительность */
  r: string;
  /** Символ */
  s: string;
  /** Счёт */
  a: string;
}
