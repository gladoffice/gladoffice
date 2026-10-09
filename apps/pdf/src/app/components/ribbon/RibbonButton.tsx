import type { ComponentType, ReactNode } from 'react';
import { Tooltip } from 'radix-ui';
import { ChevronDown } from 'lucide-react';
import clsx from 'clsx';

export type IconComponent = ComponentType<{
  size?: number | string;
  className?: string;
  strokeWidth?: number;
}>;

export interface RibbonButtonProps {
  icon: IconComponent;
  label: string;
  onClick?: () => void;
  active?: boolean;
  disabled?: boolean;
  /** Large = big icon with the label underneath (Nitro's primary buttons); small = icon + label in a row. */
  size?: 'large' | 'small';
  hint?: string;
  /** Renders a chevron to signal a menu. */
  menu?: boolean;
  testId?: string;
  children?: ReactNode;
}

export function RibbonButton({
  icon: Icon,
  label,
  onClick,
  active,
  disabled,
  size = 'large',
  hint,
  menu,
  testId,
}: RibbonButtonProps) {
  const button = (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      data-testid={testId}
      className={clsx(
        'group flex select-none items-center rounded-md border border-transparent text-[12px] leading-tight text-slate-800 outline-none transition-colors',
        'focus-visible:ring-2 focus-visible:ring-blue-500',
        size === 'large'
          ? 'h-[66px] min-w-[56px] flex-col justify-center gap-1 px-2'
          : 'h-[24px] gap-1.5 px-1.5',
        disabled
          ? 'cursor-default text-slate-400'
          : active
            ? 'border-blue-300 bg-blue-100 text-blue-900'
            : 'hover:border-slate-300 hover:bg-white active:bg-slate-200',
      )}
    >
      <Icon size={size === 'large' ? 26 : 16} strokeWidth={1.75} className="shrink-0" />
      <span
        className={clsx(
          size === 'large'
            ? 'max-w-[96px] whitespace-normal text-center [text-wrap:balance]'
            : 'whitespace-nowrap',
        )}
      >
        {label}
        {menu && <ChevronDown size={10} className="ml-0.5 inline-block align-middle" />}
      </span>
    </button>
  );
  if (!hint) return button;
  return (
    <Tooltip.Root delayDuration={500}>
      <Tooltip.Trigger asChild>{button}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          side="bottom"
          sideOffset={4}
          className="z-50 max-w-xs rounded-md bg-slate-900 px-2.5 py-1.5 text-xs text-white shadow-lg"
        >
          {hint}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
