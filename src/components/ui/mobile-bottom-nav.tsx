import type { ComponentProps } from 'react';
import {
  MobileBottomNav,
  MobileBottomNavItem as KitMobileBottomNavItem,
  mobileBottomNavItemClassName as kitMobileBottomNavItemClassName,
  mobileBottomNavItemStyle,
} from '@max89701/react-bybit-uikit/mobile-bottom-nav';

export { MobileBottomNav, mobileBottomNavItemStyle };

type MobileBottomNavItemProps = ComponentProps<typeof KitMobileBottomNavItem>;

/**
 * Класс пункта: по умолчанию компактный нижний padding скринера.
 */
export function mobileBottomNavItemClassName(active: boolean, compact = true): string {
  return kitMobileBottomNavItemClassName(active, compact);
}

/**
 * Пункт нижнего меню скринера с компактным padding.
 */
export function MobileBottomNavItem({ compact = true, ...props }: MobileBottomNavItemProps) {
  return <KitMobileBottomNavItem compact={compact} {...props} />;
}
