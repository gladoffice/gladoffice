import { useTranslation } from 'react-i18next';
import { Tooltip } from 'radix-ui';
import { Bookmark, FileStack, MessageSquare, Paperclip, ShieldCheck } from 'lucide-react';
import clsx from 'clsx';
import { useViewStore, type LeftPanel as LeftPanelId } from '@/app/stores/viewStore';
import { PagesPanel } from './PagesPanel';
import { BookmarksPanel } from './BookmarksPanel';
import { AttachmentsPanel } from './AttachmentsPanel';
import { CommentsPanel } from './CommentsPanel';
import { SignaturesPanel } from './SignaturesPanel';
import type { IconComponent } from '../ribbon/RibbonButton';
import { SvelteFeature } from '../SvelteFeature';
import SidebarResize from '@/web-svelte/SidebarResize.svelte';

const PANELS: { id: LeftPanelId; icon: IconComponent; key: string }[] = [
  { id: 'pages', icon: FileStack, key: 'panels.pages' },
  { id: 'bookmarks', icon: Bookmark, key: 'panels.bookmarks' },
  { id: 'attachments', icon: Paperclip, key: 'panels.attachments' },
  { id: 'signatures', icon: ShieldCheck, key: 'panels.signatures' },
  { id: 'comments', icon: MessageSquare, key: 'panels.comments' },
];

export function LeftPanel() {
  const { t, i18n } = useTranslation();
  const panel = useViewStore((s) => s.leftPanel);
  const toggle = useViewStore((s) => s.toggleLeftPanel);
  const width = useViewStore((s) => s.sidebarWidth);
  const resize = useViewStore((s) => s.setSidebarWidth);

  return (
    <div className="flex h-full shrink-0 border-r border-slate-300 bg-slate-100">
      <div className="flex w-9 flex-col items-center gap-1 border-r border-slate-200 py-1">
        {PANELS.map(({ id, icon: Icon, key }) => (
          <Tooltip.Root key={id} delayDuration={400}>
            <Tooltip.Trigger asChild>
              <button
                type="button"
                aria-label={t(key)}
                aria-pressed={panel === id}
                data-testid={`panel-${id}`}
                onClick={() => toggle(id)}
                className={clsx(
                  'flex h-8 w-8 items-center justify-center rounded outline-none focus-visible:ring-2 focus-visible:ring-blue-500',
                  panel === id
                    ? 'bg-white text-blue-700 shadow-sm'
                    : 'text-slate-600 hover:bg-slate-200',
                )}
              >
                <Icon size={17} />
              </button>
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Content
                side="right"
                sideOffset={6}
                className="z-50 rounded bg-slate-900 px-2 py-1 text-xs text-white"
              >
                {t(key)}
              </Tooltip.Content>
            </Tooltip.Portal>
          </Tooltip.Root>
        ))}
      </div>
      {panel && (
        <div className="flex min-w-0 flex-col" style={{ width }} data-testid="pdf-sidebar-content">
          <div className="border-b border-slate-200 px-3 py-1.5 text-[12px] font-medium text-slate-700">
            {t(PANELS.find((p) => p.id === panel)?.key ?? 'panels.pages')}
          </div>
          <div className="min-h-0 flex-1">
            {panel === 'pages' ? (
              <PagesPanel />
            ) : panel === 'bookmarks' ? (
              <BookmarksPanel />
            ) : panel === 'attachments' ? (
              <AttachmentsPanel />
            ) : panel === 'comments' ? (
              <CommentsPanel />
            ) : panel === 'signatures' ? (
              <SignaturesPanel />
            ) : (
              <div className="p-3 text-[12px] text-slate-500">{t('panels.empty')}</div>
            )}
          </div>
        </div>
      )}
      {panel && (
        <SvelteFeature
          component={SidebarResize}
          props={{ lang: i18n.language, width, onResize: resize }}
        />
      )}
    </div>
  );
}
