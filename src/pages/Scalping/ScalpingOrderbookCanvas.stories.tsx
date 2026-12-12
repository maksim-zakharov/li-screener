// @ts-nocheck
import { useEffect, useRef, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Lock } from 'lucide-react';
import {
  ScalpingOrderbookCanvas,
  type ScalpingOrderbookCanvasHandle,
} from './ScalpingOrderbookCanvas';
import type { ScalpingOrderbookBook, ScalpingOrderbookTradeCluster } from './scalping-orderbook-types';
import type {
  ScalpingOrderbookPositionBar,
  ScalpingOrderbookWorkingOrderMarker,
} from './scalping-orderbook-draw';

const mid = 97_250;

function buildDemoBook(): ScalpingOrderbookBook {
  const asks = Array.from({ length: 24 }, (_, i) => ({
    price: mid + (i + 1) * 5,
    qty: 0.12 + (i % 5) * 0.08 + (i === 2 ? 1.4 : 0),
  }));
  const bids = Array.from({ length: 24 }, (_, i) => ({
    price: mid - (i + 1) * 5,
    qty: 0.15 + (i % 4) * 0.1 + (i === 1 ? 1.1 : 0),
  }));
  return { asks, bids };
}

function buildDemoClusters(): ScalpingOrderbookTradeCluster[] {
  const now = Date.now();
  return [
    {
      timeMs: now - 800,
      firstTimeMs: now - 800,
      firstOrd: 0,
      side: 'buy',
      qty: 0.42,
      quoteQty: 0.42 * (mid - 10),
      minPrice: mid - 15,
      maxPrice: mid - 5,
      count: 3,
    },
    {
      timeMs: now - 400,
      firstTimeMs: now - 400,
      firstOrd: 1,
      side: 'sell',
      qty: 0.28,
      quoteQty: 0.28 * (mid + 10),
      minPrice: mid + 5,
      maxPrice: mid + 20,
      count: 2,
    },
    {
      timeMs: now - 150,
      firstTimeMs: now - 150,
      firstOrd: 2,
      side: 'buy',
      qty: 1.05,
      quoteQty: 1.05 * mid,
      minPrice: mid - 5,
      maxPrice: mid + 5,
      count: 6,
    },
  ];
}

const demoWorkingOrders: ScalpingOrderbookWorkingOrderMarker[] = [
  { id: 'buy-1', price: mid - 25, qty: 0.05, side: 'buy' },
  { id: 'sell-1', price: mid + 40, qty: 0.08, side: 'sell' },
  { id: 'draft-1', price: mid - 15, qty: 0.02, side: 'buy', draft: true },
];

const demoPositionLong: ScalpingOrderbookPositionBar = {
  avgPrice: mid - 30,
  qty: 0.15,
  pnl: 42.5,
  pnlLabel: '+42.50',
};

const demoPositionShort: ScalpingOrderbookPositionBar = {
  avgPrice: mid + 20,
  qty: -0.1,
  pnl: -18.2,
  pnlLabel: '−18.20',
};

const meta: Meta<typeof ScalpingOrderbookCanvas> = {
  title: 'Scalping/ScalpingOrderbookCanvas',
  component: ScalpingOrderbookCanvas,
  parameters: { layout: 'fullscreen' },
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div style={{ height: 520, width: '100%' }}>
        <Story />
      </div>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof ScalpingOrderbookCanvas>;

function SnapshotCanvas({
  book,
  clusters,
  workingOrders,
  positionBar,
  emptyMessage,
  emptyIcon,
}: {
  book?: ScalpingOrderbookBook | null;
  clusters?: ScalpingOrderbookTradeCluster[];
  workingOrders?: ScalpingOrderbookWorkingOrderMarker[];
  positionBar?: ScalpingOrderbookPositionBar | null;
  emptyMessage?: string;
  emptyIcon?: ReactNode;
}) {
  const ref = useRef<ScalpingOrderbookCanvasHandle>(null);
  useEffect(() => {
    ref.current?.applySnapshot({
      book: book ?? null,
      clusters: clusters ?? [],
    });
  }, [book, clusters]);

  return (
    <ScalpingOrderbookCanvas
      ref={ref}
      resetKey="demo"
      emptyMessage={emptyMessage}
      emptyIcon={emptyIcon}
      theme="css"
      bookVolumeUnit="notional"
      tapeVolumeUnit="notional"
      bookCompression={1}
      priceTick={5}
      workingOrders={workingOrders}
      positionBar={positionBar ?? null}
      className="relative h-full min-h-0 w-full min-w-0 bg-card"
    />
  );
}

/** Пустой стакан */
export const Empty: Story = {
  render: () => <SnapshotCanvas emptyMessage="Нет данных стакана" />,
};

/** Торги закрыты (Alor tradingStatus = 18) */
export const TradingClosed: Story = {
  render: () => (
    <SnapshotCanvas
      emptyMessage="Торги закрыты"
      emptyIcon={<Lock className="size-5 text-muted-foreground" aria-hidden />}
    />
  ),
};

/** Книга + лента сделок (кластеры) */
export const WithTrades: Story = {
  render: () => <SnapshotCanvas book={buildDemoBook()} clusters={buildDemoClusters()} />,
};

/** Лимитки на стакане */
export const WithLimitOrders: Story = {
  render: () => (
    <SnapshotCanvas
      book={buildDemoBook()}
      clusters={buildDemoClusters()}
      workingOrders={demoWorkingOrders}
    />
  ),
};

/** Открытая long-позиция */
export const WithPositionLong: Story = {
  render: () => (
    <SnapshotCanvas
      book={buildDemoBook()}
      clusters={buildDemoClusters()}
      workingOrders={demoWorkingOrders}
      positionBar={demoPositionLong}
    />
  ),
};

/** Открытая short-позиция */
export const WithPositionShort: Story = {
  render: () => (
    <SnapshotCanvas book={buildDemoBook()} clusters={buildDemoClusters()} positionBar={demoPositionShort} />
  ),
};
