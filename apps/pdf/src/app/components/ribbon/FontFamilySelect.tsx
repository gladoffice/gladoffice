// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Popover } from 'radix-ui';
import { ChevronDown } from 'lucide-react';
import { format, isLang, type Params } from '@gladoffice/i18n';
import FontPicker from '@gladoffice/fonts/FontPicker.svelte';
import { SvelteFeature } from '@/app/components/SvelteFeature';
import { familyOf } from '@/engine/text/util/fontFamily';

/** The shared picker's English strings (FONT_PICKER_STRINGS) and their keys here. */
const PICKER_KEYS: Record<string, string> = {
  'On this device': 'edit.font.picker.device',
  'GladOffice fonts': 'edit.font.picker.gladoffice',
  'In this document': 'edit.font.picker.document',
  'Show all fonts on this device': 'edit.font.picker.listAll',
  'Not available on this device': 'edit.font.picker.unavailable',
  'Search {count} fonts…': 'edit.font.picker.search',
  'No fonts match': 'edit.font.picker.noMatch',
  'Font family': 'edit.font.family',
};

interface FontFamilySelectProps {
  value: string | null;
  onChange: (family: string) => void;
  /** the families the open document names */
  documentFamilies?: readonly string[];
  mixed?: boolean;
  disabled?: boolean;
}

/**
 * The font control: a button naming the run's family that opens the shared font picker
 * (docs/spec/fonts.md): fonts on this device, GladOffice fonts, and the document's own.
 */
export function FontFamilySelect({
  value,
  onChange,
  documentFamilies = [],
  mixed = false,
  disabled = false,
}: FontFamilySelectProps) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const current = !mixed && value ? familyOf(value) : '';
  const translate = (source: string, params?: Params) =>
    PICKER_KEYS[source] ? t(PICKER_KEYS[source], params) : format(source, params);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        aria-label={t('edit.font.family')}
        data-testid="font-family"
        disabled={disabled}
        className="flex h-6 w-[150px] items-center justify-between rounded border border-slate-300 bg-white px-2 text-[12px] text-slate-800 outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50"
      >
        <span className="truncate">
          {current || (mixed ? t('edit.font.mixed') : t('edit.font.family'))}
        </span>
        <ChevronDown size={12} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={4}
          data-testid="font-picker"
          className="z-50 w-[280px] overflow-hidden rounded-md border border-slate-200 bg-white shadow-xl"
        >
          <SvelteFeature
            component={FontPicker}
            props={{
              value: current,
              onPick: (family: string) => {
                setOpen(false);
                onChange(family);
              },
              t: translate,
              lang: isLang(i18n.language) ? i18n.language : 'en',
              documentFamilies,
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
