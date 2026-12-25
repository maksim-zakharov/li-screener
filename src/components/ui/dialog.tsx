import type { ComponentProps } from 'react';
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent as KitDialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader as KitDialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
} from '@max89701/react-bybit-uikit/dialog';

export {
  Dialog,
  DialogBody,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};

type DialogContentProps = ComponentProps<typeof KitDialogContent>;
type DialogHeaderProps = ComponentProps<typeof KitDialogHeader>;

/**
 * Диалог скринера: тело всегда скроллится, шапка sticky.
 */
export function DialogContent({ layout = 'scroll', ...props }: DialogContentProps) {
  return <KitDialogContent layout={layout} {...props} />;
}

/**
 * Шапка диалога скринера, согласованная со scroll-layout.
 */
export function DialogHeader({ layout = 'scroll', ...props }: DialogHeaderProps) {
  return <KitDialogHeader layout={layout} {...props} />;
}
