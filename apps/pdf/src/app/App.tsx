// Modified by GladOffice.
import { Tooltip } from 'radix-ui';
import Ribbon from './components/ribbon/Ribbon.svelte';
import LeftPanel from './components/panels/LeftPanel.svelte';
import CommentedPageStage from './components/stage/CommentedPageStage.svelte';
import XfaWarningHost from './components/dialogs/XfaWarningHost.svelte';
import StatusBar from './components/StatusBar.svelte';
import WelcomeScreen from './components/WelcomeScreen.svelte';
import PasswordDialog from './components/dialogs/PasswordDialog.svelte';
import ErrorDialog from './components/dialogs/ErrorDialog.svelte';
import Dialogs from './components/dialogs/Dialogs.svelte';
import FindBar from './components/FindBar.svelte';
import { useUiStore } from './stores/uiStore';
import { useAnnotationStore } from './stores/annotationStore';
import { useFormStore } from './forms/formActions';
import Toasts from './components/Toasts.svelte';
import Busy from './components/Busy.svelte';
import { SvelteFeature } from './components/SvelteFeature';
import { useDocumentStore } from './stores/documentStore';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useViewStore } from './stores/viewStore';
import PropertiesPanel from './components/panels/PropertiesPanel.svelte';
import { EditorHotkeys } from './editor/EditorHotkeys';

export function App() {
  const hasDoc = useDocumentStore((s) => s.doc !== null);
  const tool = useViewStore((s) => s.tool);
  const editing = hasDoc && (tool === 'edit' || tool === 'addText');
  const annotSelected = useAnnotationStore((s) => s.selected !== null);
  const fieldSelected = useFormStore((s) => s.selected !== null);
  const tab = useViewStore((s) => s.tab);
  const showProps =
    editing || (hasDoc && annotSelected) || (hasDoc && tab === 'forms' && fieldSelected);
  useKeyboardShortcuts();

  return (
    <Tooltip.Provider>
      <div
        className="flex h-full flex-col overflow-hidden bg-slate-100 text-slate-900"
        onKeyDownCapture={(e) => {
          if (useUiStore.getState().busy === 'textFonts') {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        onBeforeInputCapture={(e) => {
          if (useUiStore.getState().busy === 'textFonts') e.preventDefault();
        }}
      >
        <SvelteFeature component={Ribbon} props={{}} />
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row" data-testid="pdf-workspace">
          <div className="flex min-h-0 min-w-0 flex-1">
            {hasDoc && <SvelteFeature component={LeftPanel} props={{}} />}
            <main className="relative flex min-w-0 flex-1 flex-col">
              {hasDoc && <SvelteFeature component={FindBar} props={{}} />}
              <div className="relative min-h-0 flex-1">
                {hasDoc ? (
                  <SvelteFeature component={CommentedPageStage} props={{}} />
                ) : (
                  <SvelteFeature component={WelcomeScreen} props={{}} />
                )}
              </div>
            </main>
          </div>
          {showProps && <SvelteFeature component={PropertiesPanel} props={{}} />}
        </div>
        {editing && <EditorHotkeys />}
        <SvelteFeature component={StatusBar} props={{}} />
        <SvelteFeature component={PasswordDialog} props={{}} />
        <SvelteFeature component={ErrorDialog} props={{}} />
        <SvelteFeature component={Dialogs} props={{}} />
        <SvelteFeature component={XfaWarningHost} props={{}} />
        <SvelteFeature component={Busy} props={{}} />
        <SvelteFeature component={Toasts} props={{}} />
      </div>
    </Tooltip.Provider>
  );
}
