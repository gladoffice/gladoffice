import { useTranslation } from 'react-i18next';
import { DropdownMenu } from 'radix-ui';
import { Combine, FilePlus2, FolderOpen, Images, Info, Printer, Save, SaveAll, Settings2, X } from 'lucide-react';
import clsx from 'clsx';
import type { ReactNode } from 'react';
import { useFileActions } from '@/app/hooks/useFileActions';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';
import { convertActions } from '@/app/convert/convertActions';
import { pageActions } from '@/app/document/pageActions';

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

export function FileMenu() {
  const { t } = useTranslation();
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
          <DropdownMenu.Separator className="my-1 h-px bg-slate-200" />
          <Item icon={<Save size={16} />} label={t('file.save')} shortcut={`${mod}S`} disabled={!hasDoc} onSelect={() => void actions.save()} />
          <Item icon={<SaveAll size={16} />} label={t('file.saveAs')} shortcut={`${mod}⇧S`} disabled={!hasDoc} onSelect={() => void actions.saveAs()} />
          <Item icon={<Printer size={16} />} label={t('file.print')} shortcut={`${mod}P`} disabled={!hasDoc} onSelect={() => openDialog('print')} />
          <Item icon={<Settings2 size={16} />} label={t('file.properties')} disabled={!hasDoc} onSelect={() => openDialog('properties')} />
          <DropdownMenu.Separator className="my-1 h-px bg-slate-200" />
          <Item icon={<X size={16} />} label={t('file.close')} shortcut={`${mod}W`} disabled={!hasDoc} onSelect={() => void actions.close()} />
          <Item icon={<Info size={16} />} label={t('file.about')} onSelect={() => setAboutOpen(true)} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
