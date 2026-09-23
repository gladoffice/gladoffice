import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import { FileText, Plus, X } from 'lucide-react';
import { activateTab, useTabsStore } from '@/app/document/tabs';
import { useFileActions } from '@/app/hooks/useFileActions';

/** One tab per open document, between the ribbon and the page area. */
export function DocumentTabs() {
  const { t } = useTranslation();
  const tabs = useTabsStore((s) => s.tabs);
  const activeId = useTabsStore((s) => s.activeId);
  const { closeTab, open } = useFileActions();
  if (tabs.length === 0) return null;

  return (
    <div className="flex h-8 shrink-0 items-end gap-0.5 overflow-x-auto border-b border-slate-300 bg-slate-200 px-1" role="tablist" aria-label={t('tabs.label')} data-testid="document-tabs">
      {tabs.map((tab) => {
        const active = tab.id === activeId;
        return (
          <div
            key={tab.id}
            role="tab"
            tabIndex={0}
            aria-selected={active}
            title={tab.path ?? tab.name}
            data-testid="document-tab"
            data-active={active || undefined}
            onClick={() => void activateTab(tab.id)}
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.preventDefault();
                void closeTab(tab.id);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                void activateTab(tab.id);
              }
            }}
            className={clsx(
              'flex h-7 min-w-0 max-w-[220px] shrink-0 cursor-default select-none items-center gap-1.5 rounded-t border border-b-0 pl-2 pr-1 text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-blue-500',
              active ? 'border-slate-300 bg-slate-100 text-slate-900' : 'border-transparent text-slate-600 hover:bg-slate-300/60',
            )}
          >
            <FileText className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden />
            <span className="truncate" data-testid="document-tab-name">{tab.name}</span>
            {tab.dirty && <span className="shrink-0 text-blue-600" aria-label={t('tabs.unsaved')} data-testid="document-tab-dirty">●</span>}
            <button
              type="button"
              aria-label={t('tabs.close', { name: tab.name })}
              title={t('tabs.close', { name: tab.name })}
              data-testid="document-tab-close"
              onClick={(e) => {
                e.stopPropagation();
                void closeTab(tab.id);
              }}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-500 hover:bg-slate-300 hover:text-slate-900"
            >
              <X className="h-3 w-3" aria-hidden />
            </button>
          </div>
        );
      })}
      <button
        type="button"
        aria-label={t('tabs.open')}
        title={t('tabs.open')}
        data-testid="document-tab-open"
        onClick={() => void open()}
        className="mb-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-600 hover:bg-slate-300"
      >
        <Plus className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  );
}
