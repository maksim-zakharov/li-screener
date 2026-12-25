// @ts-nocheck
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Filter } from 'lucide-react';
import { Button } from '@max89701/react-bybit-uikit/button';
import { cn } from '../../lib/utils';

export interface TwapBottomListHeaderProps {
  /** Заголовок секции */
  title: string;
  /** Число строк */
  count: number;
  /** Есть ли активные фильтры */
  filtersActive?: boolean;
  /** Открыть модалку фильтров */
  onOpenFilters?: () => void;
  /** className обёртки */
  className?: string;
}

/**
 * Заголовок нижней таблицы TWAP / Sizes / Айсы с кнопкой фильтров.
 */
export function TwapBottomListHeader({
  title,
  count,
  filtersActive = false,
  onOpenFilters,
  className,
}: TwapBottomListHeaderProps) {
  const { t } = useTranslation();

  return (
    <div className={cn('flex shrink-0 items-center justify-between gap-2 px-0.5', className)}>
      <h2 className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {title}
        <span className="ml-1 tabular-nums opacity-70">{count}</span>
      </h2>
      {onOpenFilters ? (
        <Button
          type="button"
          variant="icon"
          size="icon-sm"
          className="shrink-0"
          aria-pressed={filtersActive}
          title={t('scalpingMoexTwaps.filters')}
          aria-label={t('scalpingMoexTwaps.filters')}
          onClick={onOpenFilters}
        >
          <Filter />
        </Button>
      ) : null}
    </div>
  );
}
