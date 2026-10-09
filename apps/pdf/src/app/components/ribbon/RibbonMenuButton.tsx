import type { ReactNode } from 'react';
import { DropdownMenu } from 'radix-ui';
import clsx from 'clsx';
import { RibbonButton, type IconComponent } from './RibbonButton';

export interface MenuEntry {
  icon?: IconComponent;
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  testId?: string;
}

export interface RibbonMenuButtonProps {
  icon: IconComponent;
  label: string;
  entries: (MenuEntry | 'separator')[];
  disabled?: boolean;
  size?: 'large' | 'small';
  hint?: string;
  testId?: string;
  children?: ReactNode;
}

/** A ribbon button that opens a dropdown of actions. */
export function RibbonMenuButton({
  icon,
  label,
  entries,
  disabled,
  size = 'large',
  hint,
  testId,
}: RibbonMenuButtonProps) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild disabled={disabled}>
        <div>
          <RibbonButton
            icon={icon}
            label={label}
            size={size}
            disabled={disabled}
            hint={hint}
            menu
            testId={testId}
          />
        </div>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={2}
          className="z-50 min-w-[190px] rounded-md border border-slate-200 bg-white p-1 shadow-xl"
        >
          {entries.map((entry, i) =>
            entry === 'separator' ? (
              <DropdownMenu.Separator key={`sep-${i}`} className="my-1 h-px bg-slate-200" />
            ) : (
              <DropdownMenu.Item
                key={entry.label}
                disabled={entry.disabled}
                onSelect={entry.onSelect}
                data-testid={entry.testId}
                className={clsx(
                  'flex cursor-default select-none items-center gap-2.5 rounded px-2.5 py-1.5 text-[13px] outline-none',
                  'data-[disabled]:text-slate-400 data-[highlighted]:bg-blue-600 data-[highlighted]:text-white',
                )}
              >
                {entry.icon && <entry.icon size={15} className="shrink-0" />}
                <span>{entry.label}</span>
              </DropdownMenu.Item>
            ),
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
