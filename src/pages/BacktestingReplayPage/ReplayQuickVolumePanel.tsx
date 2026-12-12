// @ts-nocheck
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { QuickVolumePanel } from '../../quick-volume/QuickVolumePanel';
import type { QuickVolumeUiState } from '../../quick-volume/quick-volume.storage';
import {
  loadReplayQuickVolumeState,
  resolveReplayQuickVolume,
  saveReplayQuickVolumeState,
} from './replay-quick-volume';

export interface ReplayQuickVolumePanelProps {
  /** className обёртки */
  className?: string;
  /** Выбранный объём изменился */
  onVolumeChange?: (volume: number) => void;
  /** Есть столбики кластеров слева (сдвигает секцию сделок) */
  showClusterColumns?: boolean;
  /** Рельс лимиток в стакане (влияет на ширину book → tapeLeft) */
  showOrderRail?: boolean;
  /** Нижняя полоса позиции (влияет на tapeLeft через раскладку) */
  showPositionBar?: boolean;
  /** Отступ снизу, px (над полосой позиции) */
  bottomOffsetPx?: number;
}

/**
 * Панель быстрого объёма реплея — свой localStorage, UI общий.
 */
export const ReplayQuickVolumePanel: React.FC<ReplayQuickVolumePanelProps> = ({
  className,
  onVolumeChange,
  showClusterColumns = false,
  showOrderRail = false,
  showPositionBar = false,
  bottomOffsetPx = 4,
}) => {
  const [state, setState] = useState<QuickVolumeUiState>(() => loadReplayQuickVolumeState());
  const onVolumeChangeRef = useRef(onVolumeChange);
  onVolumeChangeRef.current = onVolumeChange;

  useEffect(() => {
    onVolumeChangeRef.current?.(resolveReplayQuickVolume(state));
  }, [state]);

  const onStateChange = useCallback((next: QuickVolumeUiState) => {
    setState(next);
    saveReplayQuickVolumeState(next);
  }, []);

  return (
    <QuickVolumePanel
      className={className}
      state={state}
      onStateChange={onStateChange}
      layout="orderbook-tape"
      showClusterColumns={showClusterColumns}
      showOrderRail={showOrderRail}
      showPositionBar={showPositionBar}
      bottomOffsetPx={bottomOffsetPx}
    />
  );
};
