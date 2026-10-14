import type { ReactNode } from 'react';
import { Dialog } from 'radix-ui';
import { X } from 'lucide-react';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';

export interface ModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  width?: 'sm' | 'md' | 'lg';
  testId?: string;
}

/** Shared dialog chrome (Radix Dialog with our styling). */
export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
  width = 'sm',
  testId,
}: ModalProps) {
  const { t } = useTranslation();
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/30" />
        <Dialog.Content
          data-testid={testId}
          className={clsx(
            'fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] max-w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg border border-slate-200 bg-white p-5 shadow-2xl outline-none',
            width === 'sm' && 'w-[380px]',
            width === 'md' && 'w-[520px]',
            width === 'lg' && 'w-[720px]',
          )}
        >
          <div className="mb-3 flex items-start justify-between gap-4">
            <div className="min-w-0 break-words">
              <Dialog.Title className="text-[15px] font-semibold text-slate-900">
                {title}
              </Dialog.Title>
              {description ? (
                <Dialog.Description className="mt-1 text-[13px] text-slate-600">
                  {description}
                </Dialog.Description>
              ) : (
                <Dialog.Description className="sr-only">{title}</Dialog.Description>
              )}
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label={t('common.close')}
                className="shrink-0 rounded p-1 text-slate-500 hover:bg-slate-100"
              >
                <X size={16} />
              </button>
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function ModalButtons({ children }: { children: ReactNode }) {
  return <div className="mt-4 flex flex-wrap justify-end gap-2">{children}</div>;
}

export function Button({
  children,
  onClick,
  variant = 'secondary',
  type = 'button',
  disabled,
  testId,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
  type?: 'button' | 'submit';
  disabled?: boolean;
  testId?: string;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      className={clsx(
        'max-w-full rounded-md px-3.5 py-1.5 text-[13px] font-medium break-words outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50',
        variant === 'primary' && 'shrink-0 bg-blue-600 text-white hover:bg-blue-700',
        variant === 'secondary' &&
          'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50',
        variant === 'danger' && 'bg-red-600 text-(--pdf-on-accent) hover:bg-red-700',
      )}
    >
      {children}
    </button>
  );
}
