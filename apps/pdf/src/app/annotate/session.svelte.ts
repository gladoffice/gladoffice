// SPDX-License-Identifier: Apache-2.0
/** Annotate for AI in the PDF editor (docs/spec/ai.md, PDF editor), loaded with the first AI. */
import { untrack } from 'svelte';
import { toggleAnnotate, watchAnnotate } from '@gladoffice/annotate/report';
import { annotate } from '@gladoffice/annotate/state';
import { ANNOTATIONS_TOOL, annotationsWaiting, readAnnotations } from '@gladoffice/annotate/tool';
import { artboardStringsIn } from '@gladoffice/artboard/strings-in';
import { format, isLang, type Params } from '@gladoffice/i18n';
import { pdfPermissions } from '@/app/ai/page-executor';
import { exitEditMode } from '@/app/editor/editorSession';
import { formStore } from '@/app/forms/formActions';
import { lang } from '@/app/i18n.svelte';
import { annotationStore } from '@/app/stores/annotationStore';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';
import { viewStore } from '@/app/stores/viewStore';
import { hasKeyboardOwner } from '@/app/view/keyboard-navigation';
import PdfAnnotateBar from './PdfAnnotateBar.svelte';
import PdfAnnotateLayer from './PdfAnnotateLayer.svelte';
import { indexOfPage } from './page';
import { annotateSlot, type AnnotateContext } from './slot.svelte';

let strings = $state.raw((source: string) => source);
const t = (source: string, params?: Params) => {
  const code = lang();
  return format(strings(source), params, isLang(code) ? code : 'en');
};
/** The dictionary of the language now; English stays when it cannot be fetched. */
async function loadStrings(code: string) {
  const loaded = await artboardStringsIn(code).catch(() => null);
  if (loaded && code === lang()) strings = loaded;
}

/** The marks are sent out of the file: a PDF that forbids copying takes none. */
function takesMarks(): boolean {
  void documentStore.current;
  return pdfPermissions().copy;
}

/** The mode takes the pointer: the PDF's own tools and selections are put down. */
function putToolsDown() {
  const { tool, setTool } = viewStore.getState();
  if (tool === 'edit' || tool === 'addText') exitEditMode();
  setTool('annotate');
  const { select, setTextSelection, setImageSelection } = annotationStore.getState();
  select(null);
  setTextSelection(null);
  setImageSelection(null);
  formStore.getState().select(null);
}

const pickToolsUp = () => {
  if (viewStore.getState().tool === 'annotate') viewStore.getState().setTool('hand');
};

export async function startAnnotate({ agentHost, agentSessionId, onAnnotate }: AnnotateContext) {
  await loadStrings(lang());
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !annotate.active) return;
    if (hasKeyboardOwner(event, uiStore.getState().dialog !== null, false)) return;
    event.preventDefault();
    event.stopPropagation();
    annotate.close();
  };
  window.addEventListener('keydown', onKey, true);
  const stopReport = watchAnnotate(onAnnotate, takesMarks);
  const stopEffects = $effect.root(() => {
    $effect(() => void loadStrings(lang()));
    $effect(() => {
      untrack(annotate.active ? putToolsDown : pickToolsUp);
    });
    $effect(() => {
      if (viewStore.current.tool !== 'annotate') untrack(() => annotate.close());
    });
    $effect(() => {
      if (takesMarks()) return;
      untrack(() => {
        annotate.close();
        annotate.clear();
      });
    });
  });
  const stopDocument = documentStore.subscribe((state, previous) => {
    if (state.sourceGeneration !== previous.sourceGeneration) annotate.close();
    // another file, or the page was deleted: a later page may get its object number
    if (annotate.set && indexOfPage(annotate.set.pageId) < 0) annotate.clear();
  });
  annotateSlot.parts = {
    state: annotate,
    t,
    offered: () => annotate.available && takesMarks(),
    toggle: () => toggleAnnotate(takesMarks),
    Layer: PdfAnnotateLayer,
    Bar: PdfAnnotateBar,
    send:
      agentHost && agentSessionId
        ? ({ instruction, ...annotation }) =>
            agentHost.requestAgent({
              requestId: crypto.randomUUID(),
              sessionId: agentSessionId,
              intent: 'send',
              instruction,
              annotation,
            })
        : undefined,
    sent() {
      const { sent, set } = annotate;
      if (!sent || !set) return null;
      // the user may have moved the page since
      const pageIndex = indexOfPage(set.pageId) + 1;
      const now =
        pageIndex === sent.pageIndex
          ? sent
          : { ...sent, pageIndex, text: `The page is page ${pageIndex} now.\n\n${sent.text}` };
      return {
        tool: ANNOTATIONS_TOOL,
        note: annotationsWaiting(now),
        read: () => readAnnotations(now),
      };
    },
  };
  return {
    reach({ app, pictures, outside }: { app: boolean; pictures: boolean; outside: string[] }) {
      annotate.setApp(app, pictures);
      annotate.setOutside(outside);
    },
    stop() {
      annotateSlot.parts = null;
      onAnnotate?.({ offered: false, active: false });
      window.removeEventListener('keydown', onKey, true);
      stopReport();
      stopEffects();
      stopDocument();
      annotate.reset();
      pickToolsUp();
    },
  };
}
