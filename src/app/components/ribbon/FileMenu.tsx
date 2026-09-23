import { useTranslation } from 'react-i18next';
import { DropdownMenu } from 'radix-ui';
import { ChevronRight, Clock, Combine, FilePlus2, FolderOpen, Images, Info, Languages, Printer, Save, SaveAll, Settings2, X } from 'lucide-react';
import clsx from 'clsx';
import { useState, type ReactNode } from 'react';
import { getCjkRegion, setCjkRegion, type CjkRegion } from '@/engine/text/config';
import { useFileActions } from '@/app/hooks/useFileActions';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';
import { convertActions } from '@/app/convert/convertActions';
import { pageActions } from '@/app/document/pageActions';
import { useRecents } from '@/app/hooks/useRecents';
import { changeLanguage, SUPPORTED_LANGUAGES, type Language } from '@/app/i18n';
import { getPlatform } from '@/platform';

function Item({
  icon,
  label,
  shortcut,
  onSelect,
  disabled,
}: {
  icon: ReactNode;
  label: string;
  shortcut?: string;
  onSelect?: () => void;
  disabled?: boolean;
}) {
  return (
    <DropdownMenu.Item
      disabled={disabled}
      onSelect={onSelect}
      className={clsx(
        'flex cursor-default select-none items-center gap-2.5 rounded px-2.5 py-1.5 text-[13px] outline-none',
        'data-[disabled]:text-slate-400 data-[highlighted]:bg-blue-600 data-[highlighted]:text-white',
      )}
    >
      <span className="w-4 shrink-0">{icon}</span>
      <span className="flex-1">{label}</span>
      {shortcut && <span className="ml-6 text-[11px] opacity-70">{shortcut}</span>}
    </DropdownMenu.Item>
  );
}

const LANGUAGE_NAMES: Record<Language, string> = { en: 'English', fr: 'Français', 'zh-CN': '简体中文', 'zh-TW': '繁體中文' };
const itemClass = 'flex cursor-default select-none items-center gap-2.5 rounded px-2.5 py-1.5 text-[13px] outline-none data-[disabled]:text-slate-400 data-[highlighted]:bg-blue-600 data-[highlighted]:text-white';
const contentClass = 'z-50 min-w-[200px] rounded-md border border-slate-200 bg-white p-1 shadow-xl';

export function FileMenu() {
  const { t, i18n } = useTranslation();
  const [cjkRegion, updateCjkRegion] = useState(getCjkRegion);
  const recents = useRecents();
  const actions = useFileActions();
  const hasDoc = useDocumentStore((s) => s.doc !== null);
  const setAboutOpen = useUiStore((s) => s.setAboutOpen);
  const openDialog = useUiStore((s) => s.openDialog);
  const mod = navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl+';

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          data-testid="file-menu"
          className="h-full rounded-t bg-blue-600 px-4 text-[13px] font-medium text-white outline-none hover:bg-blue-700 focus-visible:ring-2 focus-visible:ring-blue-300"
        >
          {t('file.menu')}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={2}
          className="z-50 min-w-[230px] rounded-md border border-slate-200 bg-white p-1 shadow-xl"
        >
          <Item icon={<FilePlus2 size={16} />} label={t('file.newBlank')} shortcut={`${mod}N`} onSelect={() => void actions.newBlank()} />
          <Item
            icon={<Images size={16} />}
            label={t('file.newFromImages')}
            onSelect={() => void convertActions.fromImages().then((f) => f && actions.openFile(f))}
          />
          <Item icon={<Combine size={16} />} label={t('file.newFromFiles')} onSelect={() => void pageActions.combine()} />
          <Item icon={<FolderOpen size={16} />} label={t('file.open')} shortcut={`${mod}O`} onSelect={() => void actions.open()} />
          <DropdownMenu.Sub>
            <DropdownMenu.SubTrigger className={itemClass} data-testid="file-recent">
              <span className="w-4 shrink-0">
                <Clock size={16} />
              </span>
              <span className="flex-1">{t('file.recent')}</span>
              <ChevronRight size={14} className="opacity-60" />
            </DropdownMenu.SubTrigger>
            <DropdownMenu.Portal>
              <DropdownMenu.SubContent className={contentClass} sideOffset={4}>
                {recents.length === 0 && <div className="px-2.5 py-1.5 text-[13px] text-slate-400">{t('file.noRecent')}</div>}
                {recents.map((r, i) => (
                  <Item key={`${r.path ?? r.name}-${i}`} icon={<span className="text-[11px] text-slate-400">{i + 1}</span>} label={r.name} onSelect={() => void actions.openRecent(r)} />
                ))}
                {recents.length > 0 && (
                  <>
                    <DropdownMenu.Separator className="my-1 h-px bg-slate-200" />
                    <Item icon={<X size={16} />} label={t('file.clearRecent')} onSelect={() => void getPlatform().clearRecents()} />
                  </>
                )}
              </DropdownMenu.SubContent>
            </DropdownMenu.Portal>
          </DropdownMenu.Sub>
          <DropdownMenu.Separator className="my-1 h-px bg-slate-200" />
          <Item icon={<Save size={16} />} label={t('file.save')} shortcut={`${mod}S`} disabled={!hasDoc} onSelect={() => void actions.save()} />
          <Item icon={<SaveAll size={16} />} label={t('file.saveAs')} shortcut={`${mod}⇧S`} disabled={!hasDoc} onSelect={() => void actions.saveAs()} />
          <Item icon={<Printer size={16} />} label={t('file.print')} shortcut={`${mod}P`} disabled={!hasDoc} onSelect={() => openDialog('print')} />
          <Item icon={<Settings2 size={16} />} label={t('file.properties')} disabled={!hasDoc} onSelect={() => openDialog('properties')} />
          <DropdownMenu.Separator className="my-1 h-px bg-slate-200" />
          <Item icon={<X size={16} />} label={t('file.close')} shortcut={`${mod}W`} disabled={!hasDoc} onSelect={() => void actions.close()} />
          <DropdownMenu.Sub>
            <DropdownMenu.SubTrigger className={itemClass} data-testid="file-language">
              <span className="w-4 shrink-0">
                <Languages size={16} />
              </span>
              <span className="flex-1">{t('file.language')}</span>
              <ChevronRight size={14} className="opacity-60" />
            </DropdownMenu.SubTrigger>
            <DropdownMenu.Portal>
              <DropdownMenu.SubContent className={contentClass} sideOffset={4}>
                <DropdownMenu.RadioGroup value={i18n.language} onValueChange={(v) => void changeLanguage(v as Language)}>
                  {SUPPORTED_LANGUAGES.map((lng) => (
                    <DropdownMenu.RadioItem key={lng} value={lng} className={itemClass} data-testid={`language-${lng}`}>
                      <span className="w-4 shrink-0 text-center">
                        <DropdownMenu.ItemIndicator>•</DropdownMenu.ItemIndicator>
                      </span>
                      <span className="flex-1">{LANGUAGE_NAMES[lng]}</span>
                    </DropdownMenu.RadioItem>
                  ))}
                </DropdownMenu.RadioGroup>
              </DropdownMenu.SubContent>
            </DropdownMenu.Portal>
          </DropdownMenu.Sub>
          <DropdownMenu.Sub>
            <DropdownMenu.SubTrigger className={itemClass}>
              <Languages size={16} /><span className="flex-1">{t('file.cjkForms')}</span><ChevronRight size={14} />
            </DropdownMenu.SubTrigger>
            <DropdownMenu.Portal>
              <DropdownMenu.SubContent className={contentClass} sideOffset={4}>
                <DropdownMenu.RadioGroup value={cjkRegion} onValueChange={(value) => {
                  const region = value as CjkRegion;
                  setCjkRegion(region); updateCjkRegion(region);
                  try { localStorage.setItem('gladoffice-pdf-cjk-region', region); } catch { /* Storage is optional. */ }
                }}>
                  {(['SC', 'TC', 'JP'] as const).map((region) => (
                    <DropdownMenu.RadioItem key={region} value={region} className={itemClass}>
                      <span className="w-4"><DropdownMenu.ItemIndicator>•</DropdownMenu.ItemIndicator></span>
                      {{ SC: '简体中文', TC: '繁體中文', JP: '日本語' }[region]}
                    </DropdownMenu.RadioItem>
                  ))}
                </DropdownMenu.RadioGroup>
              </DropdownMenu.SubContent>
            </DropdownMenu.Portal>
          </DropdownMenu.Sub>
          <Item icon={<Info size={16} />} label={t('file.about')} onSelect={() => setAboutOpen(true)} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
