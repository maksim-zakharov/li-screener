// @ts-nocheck
import type { Meta, StoryObj } from '@storybook/react-vite';
import { mocked } from 'storybook/test';
import { fetchMoexSecurityOrderbookMeta } from './moex-securities-search';
import { MoexScalpingOrderbookWidget } from './MoexScalpingOrderbookWidget';

const meta: Meta<typeof MoexScalpingOrderbookWidget> = {
  title: 'ScalpingMoex/MoexScalpingOrderbookWidget',
  component: MoexScalpingOrderbookWidget,
  parameters: { layout: 'fullscreen' },
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="relative" style={{ height: 480 }}>
        <Story />
      </div>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof MoexScalpingOrderbookWidget>;

export const Default: Story = {
  args: { dataService: undefined, symbol: 'SiH6' },
};

/**
 * Alor `tradingStatus === 18`: «Торги закрыты» + иконка, без подписки на стакан.
 */
export const TradingClosed: Story = {
  args: { dataService: undefined, symbol: 'CNYRUB_TOM' },
  beforeEach: () => {
    mocked(fetchMoexSecurityOrderbookMeta).mockResolvedValue({
      minstep: 0.0005,
      tradingStatus: 18,
      tradingClosed: true,
    });
  },
};
