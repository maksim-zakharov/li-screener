import type { ComponentProps } from 'react';
import {
  AppHeader as KitAppHeader,
  AppHeaderActions,
  AppHeaderAutoHide,
  AppHeaderNav,
  AppHeaderNavLink,
  APP_CHROME_OFFSET_AUTO_HIDE,
  APP_CHROME_OFFSET_DEFAULT,
  APP_CHROME_OFFSET_VAR,
  APP_HEADER_BORDER_COLOR,
  appHeaderNavLinkClassName,
} from '@max89701/react-bybit-uikit/app-header';

export {
  AppHeaderActions,
  AppHeaderAutoHide,
  AppHeaderNav,
  AppHeaderNavLink,
  APP_CHROME_OFFSET_AUTO_HIDE,
  APP_CHROME_OFFSET_DEFAULT,
  APP_CHROME_OFFSET_VAR,
  APP_HEADER_BORDER_COLOR,
  appHeaderNavLinkClassName,
};

type AppHeaderProps = ComponentProps<typeof KitAppHeader>;

/**
 * Шапка скринера: доп. 0.5rem сверху, чтобы статус-бар iOS PWA не наезжал на меню.
 */
export function AppHeader({ safeAreaTopExtra = '0.5rem', ...props }: AppHeaderProps) {
  return <KitAppHeader safeAreaTopExtra={safeAreaTopExtra} {...props} />;
}
