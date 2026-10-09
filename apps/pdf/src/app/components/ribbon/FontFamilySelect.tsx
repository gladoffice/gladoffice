import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Select } from 'radix-ui';
import { Check, ChevronDown, FolderDown } from 'lucide-react';
import clsx from 'clsx';
import {
  groupByFamily,
  isLocalFontAccessSupported,
  listLocalFonts,
  loadedLocalFonts,
  subscribeLocalFonts,
} from '@/engine/text/util/localFonts';
import { familyOf } from '@/engine/text/util/fontFamily';

export interface FontFamilyOption {
  value: string;
  label: string;
}

/** Standard PDF faces plus bundled regional CJK font programs. */
export const BUILT_IN_FONT_FAMILIES: FontFamilyOption[] = [
  { value: 'Helvetica', label: 'Helvetica' },
  { value: 'Helvetica-Bold', label: 'Helvetica Bold' },
  { value: 'Helvetica-Oblique', label: 'Helvetica Oblique' },
  { value: 'Times-Roman', label: 'Times Roman' },
  { value: 'Times-Bold', label: 'Times Bold' },
  { value: 'Times-Italic', label: 'Times Italic' },
  { value: 'Courier', label: 'Courier' },
  { value: 'Courier-Bold', label: 'Courier Bold' },
  { value: 'Noto Sans SC', label: 'Noto Sans SC · 简体中文' },
  { value: 'Noto Sans TC', label: 'Noto Sans TC · 繁體中文' },
  { value: 'Noto Sans JP', label: 'Noto Sans JP · 日本語' },
];

interface FontFamilySelectProps {
  value: string | null;
  onChange: (family: string) => void;
  mixed?: boolean;
  disabled?: boolean;
}

function Item({ value, label, disabled }: { value: string; label: string; disabled?: boolean }) {
  return (
    <Select.Item
      value={value}
      disabled={disabled}
      className={clsx(
        'relative flex cursor-default select-none items-center rounded py-1 pl-6 pr-3 text-[12px] outline-none',
        'data-[disabled]:text-slate-400 data-[highlighted]:bg-blue-600 data-[highlighted]:text-white',
      )}
    >
      <Select.ItemIndicator className="absolute left-1.5">
        <Check size={12} />
      </Select.ItemIndicator>
      <Select.ItemText>{label}</Select.ItemText>
    </Select.Item>
  );
}

/** Font picker: the run's own face, the base-14 set and (on request) installed fonts. */
export function FontFamilySelect({
  value,
  onChange,
  mixed = false,
  disabled = false,
}: FontFamilySelectProps) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const supported = useMemo(() => isLocalFontAccessSupported(), []);
  const localFonts = useSyncExternalStore(subscribeLocalFonts, loadedLocalFonts, loadedLocalFonts);
  const deviceFamilies = useMemo(() => {
    if (!localFonts) return [];
    const builtIn = new Set(BUILT_IN_FONT_FAMILIES.map((o) => o.value.toLowerCase()));
    return groupByFamily(localFonts)
      .map((f) => f.family)
      .filter((f) => !builtIn.has(f.toLowerCase()));
  }, [localFonts]);
  const loadDeviceFonts = useCallback(async () => {
    setLoading(true);
    try {
      await listLocalFonts();
    } finally {
      setLoading(false);
    }
  }, []);
  const isKnown = useCallback(
    (family: string) =>
      BUILT_IN_FONT_FAMILIES.some((o) => o.value === family) || deviceFamilies.includes(family),
    [deviceFamilies],
  );
  const documentFamily = !mixed && value && !isKnown(value) ? value : null;
  const selected = mixed || !value ? '' : isKnown(value) || documentFamily === value ? value : '';

  return (
    <div className="flex items-center gap-1">
      <Select.Root value={selected} onValueChange={(v) => v && onChange(v)} disabled={disabled}>
        <Select.Trigger
          aria-label={t('edit.font.family')}
          data-testid="font-family"
          className="flex h-6 w-[150px] items-center justify-between rounded border border-slate-300 bg-white px-2 text-[12px] text-slate-800 outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50"
        >
          <span className="truncate">
            <Select.Value placeholder={mixed ? t('edit.font.mixed') : t('edit.font.family')} />
          </span>
          <Select.Icon>
            <ChevronDown size={12} />
          </Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Content
            position="popper"
            sideOffset={4}
            className="z-50 max-h-[320px] min-w-[200px] overflow-auto rounded-md border border-slate-200 bg-white p-1 shadow-xl"
          >
            <Select.Viewport>
              {documentFamily && (
                <Select.Group>
                  <Select.Label className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    {t('edit.font.documentGroup')}
                  </Select.Label>
                  <Item value={documentFamily} label={familyOf(documentFamily)} disabled />
                </Select.Group>
              )}
              <Select.Group>
                <Select.Label className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  {t('edit.font.builtInGroup')}
                </Select.Label>
                {BUILT_IN_FONT_FAMILIES.map((o) => (
                  <Item key={o.value} value={o.value} label={o.label} />
                ))}
              </Select.Group>
              {deviceFamilies.length > 0 && (
                <Select.Group>
                  <Select.Label className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    {t('edit.font.deviceGroup')}
                  </Select.Label>
                  {deviceFamilies.map((f) => (
                    <Item key={f} value={f} label={f} />
                  ))}
                </Select.Group>
              )}
            </Select.Viewport>
          </Select.Content>
        </Select.Portal>
      </Select.Root>
      {supported && deviceFamilies.length === 0 && (
        <button
          type="button"
          title={t('edit.font.useDeviceFonts')}
          aria-label={t('edit.font.useDeviceFonts')}
          disabled={loading || disabled}
          onClick={() => void loadDeviceFonts()}
          className="rounded p-1 text-slate-600 hover:bg-slate-200 disabled:opacity-50"
        >
          <FolderDown size={14} />
        </button>
      )}
    </div>
  );
}
