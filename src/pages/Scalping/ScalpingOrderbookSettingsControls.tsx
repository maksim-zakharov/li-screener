// @ts-nocheck
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Settings } from 'lucide-react';
import { Button } from '../../components/ui/button';
import {
  ScalpingOrderbookSettingsDialog,
  type ScalpingOrderbookDataSource,
} from './ScalpingOrderbookSettingsDialog';
import {
  getScalpingOrderbookTickerSettings,
  loadScalpingOrderbookSettingsMap,
  upsertScalpingOrderbookTickerSettings,
  type BybitOrderbookDepthKind,
  type ScalpingOrderbookTickerSettings,
} from './scalping-orderbook-settings';
import {
  resolveScalpingOrderbookPaneLayout,
  SCALPING_ORDERBOOK_SETTINGS_BTN_PX,
} from './scalping-orderbook-draw';
import { useScalpingOrderbookShell } from './ScalpingOrderbookCanvas';

export interface ScalpingOrderbookSettingsControlsProps {
  /** Ключ настроек (тикер / chart-тикер) */
  settingsKey: string;
  /** Подпись в заголовке модалки */
  tickerLabel: string;
  /** Текущие настройки применились */
  onSettingsChange: (settings: ScalpingOrderbookTickerSettings) => void;
  /**
   * Показать переключатель «Данные Alor / FSR» (admin + ключ).
   * Только live MOEX; реплей/CEX не передают.
   */
  showFsrDataSourceToggle?: boolean;
  /** Показать «Показывать позицию из FSR» (только admin). */
  showFsrPositionToggle?: boolean;
  /** Показать переключатель глубины Bybit (spot/linear). */
  showBybitOrderbookDepthToggle?: boolean;
  /** @deprecated используйте {@link showBybitOrderbookDepthToggle} */
  showBybitSpotDepthToggle?: boolean;
  /** Spot или linear для переключателя глубины. */
  bybitOrderbookDepthKind?: BybitOrderbookDepthKind;
  /** Показать переключатель глубины MOEX/Alor (10 / 20 / 50). */
  showMoexOrderbookDepthToggle?: boolean;
  /** Смена источника данных (книга + лента) сразу */
  onDataSourceChange?: (source: ScalpingOrderbookDataSource) => void;
  /**
   * Дефолт при отсутствии сохранённых настроек и для «Сбросить».
   * Крипта: defaultCryptoScalpingOrderbookTickerSettings.
   */
  defaultsFactory?: () => ScalpingOrderbookTickerSettings;
  /** Колонки кластеров слева (как у canvas) — для позиции кнопки в шапке «Ср. объём» */
  showClusterColumns?: boolean;
  /** Рельс рабочих ордеров справа от стакана */
  showOrderRail?: boolean;
  /** Нижняя полоса позиции */
  showPositionBar?: boolean;
}

/**
 * Кнопка настроек справа в шапке «Ср. объём» + модалка; грузит/сохраняет настройки тикера.
 */
export const ScalpingOrderbookSettingsControls: React.FC<ScalpingOrderbookSettingsControlsProps> = ({
  settingsKey,
  tickerLabel,
  onSettingsChange,
  showFsrDataSourceToggle = false,
  showFsrPositionToggle = false,
  showBybitOrderbookDepthToggle = false,
  showBybitSpotDepthToggle = false,
  bybitOrderbookDepthKind = 'spot',
  showMoexOrderbookDepthToggle = false,
  onDataSourceChange,
  defaultsFactory,
  showClusterColumns = false,
  showOrderRail = false,
  showPositionBar = false,
}) => {
  const onSettingsChangeRef = useRef(onSettingsChange);
  onSettingsChangeRef.current = onSettingsChange;
  const defaultsFactoryRef = useRef(defaultsFactory);
  defaultsFactoryRef.current = defaultsFactory;
  const buttonRef = useRef<HTMLButtonElement>(null);

  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState<ScalpingOrderbookTickerSettings>(() =>
    getScalpingOrderbookTickerSettings(
      loadScalpingOrderbookSettingsMap(),
      settingsKey,
      defaultsFactory,
    ),
  );
  const [buttonStyle, setButtonStyle] = useState<React.CSSProperties>({
    left: 4,
    top: 2,
  });

  useEffect(() => {
    const next = getScalpingOrderbookTickerSettings(
      loadScalpingOrderbookSettingsMap(),
      settingsKey,
      defaultsFactoryRef.current,
    );
    setSettings(next);
    onSettingsChangeRef.current(next);
  }, [settingsKey]);

  const shell = useScalpingOrderbookShell();
  /** Вне canvas — показываем; внутри — только когда есть снимок стакана. */
  const showButton = shell == null ? true : shell.hasBook;
  /** Раскладка как у canvas (рельс/кластеры), иначе кнопка уезжает на столбец стакана. */
  const layoutClusterColumns = shell?.showClusterColumns ?? showClusterColumns;
  const layoutClusterColumnCount = shell?.clusterSectionColumns;
  const layoutOrderRail = shell?.showOrderRail ?? showOrderRail;

  useLayoutEffect(() => {
    if (!showButton) return;
    const parent = buttonRef.current?.parentElement;
    if (!parent) return;

    const update = () => {
      const layout = resolveScalpingOrderbookPaneLayout({
        width: parent.clientWidth,
        height: parent.clientHeight,
        showClusterColumns: layoutClusterColumns,
        clusterColumnCount: layoutClusterColumnCount,
        showOrderRail: layoutOrderRail,
        showPositionBar,
      });
      if (!(layout.tapeW > 8)) {
        setButtonStyle({ left: layout.tapeLeft + 2, top: 2 });
        return;
      }
      /** Правый край ленты принтов (шапка «Ср. объём»), не над стаканом. */
      const left = Math.max(
        layout.tapeLeft + 2,
        layout.tapeLeft + layout.tapeW - SCALPING_ORDERBOOK_SETTINGS_BTN_PX - 2,
      );
      setButtonStyle({ left, top: 2 });
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(parent);
    return () => ro.disconnect();
  }, [showButton, layoutClusterColumns, layoutClusterColumnCount, layoutOrderRail, showPositionBar]);

  const handleSave = useCallback(
    (next: ScalpingOrderbookTickerSettings) => {
      const saved = upsertScalpingOrderbookTickerSettings(settingsKey, next);
      setSettings(saved);
      onSettingsChangeRef.current(saved);
    },
    [settingsKey],
  );

  const handleDataSourceChange = useCallback(
    (source: ScalpingOrderbookDataSource) => {
      const saved = upsertScalpingOrderbookTickerSettings(settingsKey, { dataSource: source });
      setSettings(saved);
      onSettingsChangeRef.current(saved);
      onDataSourceChange?.(source);
    },
    [onDataSourceChange, settingsKey],
  );

  const disabled = !settingsKey.trim();

  useEffect(() => {
    if (!showButton && open) setOpen(false);
  }, [showButton, open]);

  return (
    <>
      {showButton ? (
        <Button
          ref={buttonRef}
          type="button"
          variant="ghost"
          size="icon"
          disabled={disabled}
          style={buttonStyle}
          className="absolute z-10 size-6 rounded bg-transparent text-muted-foreground shadow-none hover:bg-transparent hover:text-foreground"
          title="Настройки стакана"
          aria-label="Настройки стакана"
          onClick={(e) => {
            e.stopPropagation();
            const fresh = getScalpingOrderbookTickerSettings(
              loadScalpingOrderbookSettingsMap(),
              settingsKey,
              defaultsFactoryRef.current,
            );
            setSettings(fresh);
            onSettingsChangeRef.current(fresh);
            setOpen(true);
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <Settings className="size-3.5" />
        </Button>
      ) : null}
      <ScalpingOrderbookSettingsDialog
        open={open}
        onOpenChange={setOpen}
        tickerLabel={tickerLabel}
        values={settings}
        onSave={handleSave}
        showFsrDataSourceToggle={showFsrDataSourceToggle}
        showFsrPositionToggle={showFsrPositionToggle}
        showBybitOrderbookDepthToggle={
          showBybitOrderbookDepthToggle || showBybitSpotDepthToggle
        }
        bybitOrderbookDepthKind={
          showBybitSpotDepthToggle && !showBybitOrderbookDepthToggle
            ? 'spot'
            : bybitOrderbookDepthKind
        }
        showMoexOrderbookDepthToggle={showMoexOrderbookDepthToggle}
        onDataSourceChange={handleDataSourceChange}
        defaultsFactory={defaultsFactory}
      />
    </>
  );
};
