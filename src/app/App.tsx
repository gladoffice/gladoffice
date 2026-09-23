import { useEffect } from 'react';
import { Tooltip } from 'radix-ui';
import { useTranslation } from 'react-i18next';
import { Ribbon } from './components/ribbon/Ribbon';
import { LeftPanel } from './components/panels/LeftPanel';
import { PageStage } from './components/stage/PageStage';
import { StatusBar } from './components/StatusBar';
import { WelcomeScreen } from './components/WelcomeScreen';
import { PasswordDialog } from './components/dialogs/PasswordDialog';
import { ErrorDialog } from './components/dialogs/ErrorDialog';
import { AboutDialog } from './components/dialogs/AboutDialog';
import { UnsavedDialog } from './components/dialogs/UnsavedDialog';
import { Dialogs } from './components/dialogs/Dialogs';
import { FindBar } from './components/FindBar';
import { useUiStore } from './stores/uiStore';
import { useAnnotationStore } from './stores/annotationStore';
import { useFormStore } from './forms/formActions';
import { Toasts } from './components/Toasts';
import { UpdatePrompt } from './components/UpdatePrompt';
import { useDocumentStore } from './stores/documentStore';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useFileDrop } from './hooks/useFileDrop';
import { useFileActions } from './hooks/useFileActions';
import { getPlatform } from '@/platform';
import { useViewStore } from './stores/viewStore';
import { PropertiesPanel } from './components/panels/PropertiesPanel';
import { EditorHotkeys } from './editor/EditorHotkeys';
import { DocumentTabs } from './components/DocumentTabs';
import { hasUnsavedTabs, useTabsStore } from './document/tabs';

export function App() {
  const { t } = useTranslation();
  const hasDoc = useDocumentStore((s) => s.doc !== null);
  const fileName = useDocumentStore((s) => s.file?.name);
  const dirty = useDocumentStore((s) => s.dirty);
  const { openFile, confirmCloseAll } = useFileActions();
  const activeTab = useTabsStore((s) => s.activeId);
  const tool = useViewStore((s) => s.tool);
  const editing = hasDoc && (tool === 'edit' || tool === 'addText');
  const busy = useUiStore((s) => s.busy);
  const busyDetail = useUiStore((s) => s.busyDetail);
  const busyCancel = useUiStore((s) => s.busyCancel);
  const annotSelected = useAnnotationStore((s) => s.selected !== null);
  const fieldSelected = useFormStore((s) => s.selected !== null);
  const tab = useViewStore((s) => s.tab);
  const showProps = editing || (hasDoc && annotSelected) || (hasDoc && tab === 'forms' && fieldSelected);
  useKeyboardShortcuts();
  const dragging = useFileDrop();

  useEffect(() => getPlatform().onOpenWithFile((file) => void openFile(file)), [openFile]);

  useEffect(() => getPlatform().onCloseRequested({ hasUnsaved: hasUnsavedTabs, confirm: confirmCloseAll }), [confirmCloseAll]);

  useEffect(() => {
    document.title = fileName ? `${dirty ? '• ' : ''}${fileName} - ${t('app.name')}` : t('app.name');
  }, [fileName, dirty, t]);

  return (
    <Tooltip.Provider>
      <div className="flex h-full flex-col overflow-hidden bg-slate-100 text-slate-900"
        onKeyDownCapture={(e) => {
          if (useUiStore.getState().busy === 'textFonts') { e.preventDefault(); e.stopPropagation(); }
        }}
        onBeforeInputCapture={(e) => {
          if (useUiStore.getState().busy === 'textFonts') e.preventDefault();
        }}
      >
        <Ribbon />
        <DocumentTabs />
        <div className="flex min-h-0 flex-1">
          {hasDoc && <LeftPanel key={activeTab} />}
          <main className="relative flex min-w-0 flex-1 flex-col">
            {hasDoc && <FindBar />}
            <div className="relative min-h-0 flex-1">{hasDoc ? <PageStage key={activeTab} /> : <WelcomeScreen />}</div>
          </main>
          {showProps && <PropertiesPanel />}
        </div>
        {editing && <EditorHotkeys />}
        <StatusBar />
        {dragging && (
          <div className="pointer-events-none fixed inset-0 z-30 flex items-center justify-center bg-blue-600/10 ring-4 ring-inset ring-blue-500">
            <div className="rounded-lg bg-white px-6 py-3 text-sm font-medium text-blue-700 shadow-lg">{t('welcome.dropHint')}</div>
          </div>
        )}
        <PasswordDialog />
        <ErrorDialog />
        <AboutDialog />
        <UnsavedDialog />
        <Dialogs />
        {busy && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-white/40" data-testid="busy">
            <div className="flex items-center gap-3 rounded-lg bg-white px-5 py-3 text-sm text-slate-700 shadow-xl">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
              <span>
                {busy === 'textFonts' ? t('status.loadingTextFont') : t('status.working')}
                {busyDetail && <span className="block text-[12px] text-slate-500" data-testid="busy-detail">{busyDetail}</span>}
                {busyCancel && <button type="button" onClick={busyCancel} className="mt-2 rounded border border-slate-300 px-3 py-1 text-sm" data-testid="busy-cancel">{t('common.cancel')}</button>}
              </span>
            </div>
          </div>
        )}
        <Toasts />
        <UpdatePrompt />
      </div>
    </Tooltip.Provider>
  );
}
