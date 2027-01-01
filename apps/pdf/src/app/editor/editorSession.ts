// SPDX-License-Identifier: Apache-2.0
/**
 * App-level glue for edit mode: one `EditorStore` for the app, attached to
 * the viewer's `PdfDocument` on demand, kept in sync with the document store
 * (page re-renders, dirty flag) and detached when the document goes away.
 */
import { EditorStore } from '@/engine/text/store/EditorStore';
import {
  attachEditor,
  prepareBytes,
  rawEdit,
  readPage,
  serialize,
  EditorAttachmentSuperseded,
} from '@/engine/text/session';
import type { PageSnapshot } from '@/engine/text/types';
import { onPages, pdfEdits } from '@/app/document/edits';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { finishedSave } from '@/app/document/finishedSave';
import { isSigned, rawDocument } from '@/app/document/saveDocument';
import { adoptBytes } from '@/app/document/turns';
import {
  FallbackFontError,
  ensureFamilyFont,
  ensureFontsForText,
  fallbackReady,
  familyFontFor,
  familyFontReady,
  familyNeeds,
  warmFamilyFont,
} from '@/engine/fonts/fallback';
import { errorMessage, isInputMistake } from '@/app/error-message';
import { uiStore } from '@/app/stores/uiStore';
import { historyStore } from '@/app/stores/historyStore';
import { t } from '@/app/i18n.svelte';

export const editorStore = new EditorStore();

let attaching: Promise<void> | null = null;
let attachingDocument: import('@/engine/pdfium/document').PdfDocument | null = null;
let attachingGeneration = -1;
let lastPages: PageSnapshot[] = [];
let pendingTextEdits: Promise<boolean> | null = null;

/**
 * Keep PDF mutations synchronous, but wait for a missing font before touching any objects:
 * subsets of `family` (the run's GladOffice or device face) and of the fallbacks for `text`.
 * `supportedText` is what the run's own font already draws. An edit that waits gives a promise
 * of whether it was made. Without the font, `editWithout` gets the letters of `text` that lack one
 * and may make the edit without them: true when it did.
 */
export function withTextFonts(
  text: string,
  edit: () => void,
  supportedText = '',
  family = '',
  editWithout?: (lacking: string[]) => boolean,
): Promise<boolean> | void {
  const doc = editorStore.document;
  if (!doc) return;
  const familyDraws = (ch: string) => !!family && !!familyFontFor(family, ch);
  // Typing waits only for a family already drawn in its own face (the user chose it,
  // or it was warmed); others are warmed in the background and substituted meanwhile.
  const added = [...text].filter((ch) => !supportedText.includes(ch)).join('');
  const needsFamily = familyFontReady(family) && familyNeeds(family, added);
  if (!needsFamily) warmFamilyFont(family, text);
  // Characters the run's own font may lack, and its family does not draw.
  const needsFallback = () =>
    [...text].some(
      (ch) => ch.codePointAt(0)! >= 128 && !supportedText.includes(ch) && !familyDraws(ch),
    );
  if (
    !pendingTextEdits &&
    !needsFamily &&
    (!needsFallback() ||
      [...text].every((ch) => /\s/u.test(ch) || familyDraws(ch) || fallbackReady(ch, family)))
  ) {
    edit();
    return;
  }
  const ui = uiStore.getState();
  if (!pendingTextEdits) ui.setBusy('textFonts');
  const work = (async () => {
    if (pendingTextEdits) await pendingTextEdits;
    if (editorStore.document !== doc) return false;
    // The run's own face when it can be had; else the fallbacks draw the rest.
    if (needsFamily) await ensureFamilyFont(family, text);
    if (needsFallback())
      await ensureFontsForText([...text].filter((ch) => !familyDraws(ch)).join(''), family);
    if (editorStore.document !== doc) return false;
    edit();
    return true;
  })().catch((error: unknown) => {
    if (editorStore.document !== doc) return false;
    const lacking =
      error instanceof FallbackFontError
        ? [...new Set(error.characters)].filter(
            (ch) => ch.codePointAt(0)! >= 128 && !supportedText.includes(ch),
          )
        : [];
    const message =
      lacking.length && editWithout?.(lacking)
        ? t('dialogs.error.fontLettersLeftOut', { characters: lacking.join(' ') })
        : errorMessage(error);
    ui.showError(t('dialogs.error.title'), message, isInputMistake(error));
    return false;
  });
  const tracked = work.finally(() => {
    if (pendingTextEdits === tracked) {
      pendingTextEdits = null;
      if (uiStore.getState().busy === 'textFonts') ui.setBusy(null);
    }
  });
  pendingTextEdits = tracked;
  return work;
}

/** True when the editor is attached to the document currently open in the viewer. */
export function isEditorAttached(): boolean {
  const doc = documentStore.getState().doc;
  const editorDoc = editorStore.document;
  return !!doc && !!editorDoc && editorDoc.hostDocument === doc;
}

export function isEditing(): boolean {
  const tool = viewStore.getState().tool;
  return (tool === 'edit' || tool === 'addText') && isEditorAttached();
}

/** Attach the editor to the open document (running the load-time repairs first). */
export async function attachToCurrentDocument(): Promise<void> {
  const st = documentStore.getState();
  if (!st.doc || !st.file) return;
  if (attaching && attachingDocument === st.doc && attachingGeneration === st.sourceGeneration)
    return await attaching;
  let expected = st.doc;
  const isCurrent = () => {
    const now = documentStore.getState();
    return (
      now.doc === expected &&
      now.sourceGeneration === st.sourceGeneration &&
      !now.loading &&
      !expected.isDisposed
    );
  };
  const work = (async () => {
    if (isEditorAttached()) return;
    // Repairs and native snapshot publication must never cross a source epoch.
    const { bytes } = st.file!;
    const prepared = isSigned(st.doc!) ? bytes : await prepareBytes(bytes);
    if (!isCurrent()) return;
    if (prepared !== bytes) {
      const assertCurrent = () => {
        if (!isCurrent()) throw new EditorAttachmentSuperseded();
      };
      const adopted = await adoptBytes(bytes, assertCurrent, prepared);
      if (!adopted) return;
      expected = adopted;
    }
    if (!isCurrent()) return;
    lastPages = [];
    try {
      await attachEditor(expected, bytes, editorStore, documentStore.getState().dirty);
    } catch (error) {
      if (error instanceof EditorAttachmentSuperseded || !isCurrent()) return;
      throw error;
    }
    if (!isCurrent() || editorStore.document?.hostDocument !== expected) return;
    lastPages = editorStore.getState().pages;
  })().finally(() => {
    // A superseded loader cannot erase the successor's in-flight identity.
    if (attaching === work) {
      attaching = null;
      attachingDocument = null;
      attachingGeneration = -1;
    }
  });
  attaching = work;
  attachingDocument = st.doc;
  attachingGeneration = st.sourceGeneration;
  return await work;
}

export function detachEditor(): void {
  if (editorStore.document) editorStore.clearDocument();
  lastPages = [];
}

export async function enterEditMode(): Promise<void> {
  await attachToCurrentDocument();
  if (!isEditorAttached()) return;
  viewStore.getState().setTool('edit');
  viewStore.getState().setTab('edit');
}

/** Choosing the Edit tab, or Home › Edit: show the tab and start editing when a document is open. */
export function openEditTab(): void {
  const view = viewStore.getState();
  const editing = view.tool === 'edit' || view.tool === 'addText';
  view.setTab('edit');
  if (!editing && documentStore.getState().doc) void enterEditMode();
}

export function exitEditMode(): void {
  editorStore.selection.clear();
  const view = viewStore.getState();
  view.setTool('hand');
  if (view.tab === 'edit') view.setTab('home');
}

/** Make sure a page's runs are read (called when a page scrolls into view while editing). */
export function ensurePageRead(pageIndex: number): void {
  if (!isEditorAttached()) return;
  const doc = editorStore.document;
  if (!doc) return;
  if (doc.page(pageIndex).loaded) return;
  try {
    readPage(editorStore, pageIndex);
  } catch (e) {
    console.error('page read failed', e);
  }
}

/** What a box reads while an input method composes a word in it, and the box's edit. */
let composed: { text: string; edit(text: string): void } | null = null;
let composedIn: unknown = null;
export const setComposed = (word: typeof composed): void => {
  composed = word;
  composedIn = documentStore.getState().doc;
};

/** Land the word being composed as it stands: the input method goes on, and its end is the next edit. */
export function commitComposition(): void {
  const word = composed;
  composed = null;
  // another document may have the same run ids
  if (word && composedIn === documentStore.getState().doc) word.edit(word.text);
}

/** Waits until text edits held for a font have landed; false when one was dropped. */
export async function settleTextEdits(): Promise<boolean> {
  commitComposition();
  for (let pending = pendingTextEdits; pending; pending = pendingTextEdits) {
    if (!(await pending)) return false;
  }
  return true;
}

/**
 * Serialise the current document through the editor when it is attached. `onRead` runs in the
 * step that reads the document, and again if it must be read again: an edit after it is not in
 * the bytes. `recovery` stops a recovery copy.
 */
export async function currentDocumentBytes(
  onRead?: () => void,
  recovery?: AbortSignal,
): Promise<Uint8Array | null> {
  const expectedDocument = documentStore.getState().doc;
  if (!(await settleTextEdits())) return null;
  const { doc, file } = documentStore.getState();
  if (doc !== expectedDocument || !doc || !file) return null;
  return finishedSave(() => {
    const st = documentStore.getState();
    if (!st.doc || !st.file) throw new DOMException('The PDF was closed.', 'AbortError');
    onRead?.();
    if (isEditorAttached() && editorStore.document) return rawEdit(editorStore.document);
    // Every operation stores its own serialisation, so unchanged bytes are
    // handed back as they are (a re-serialisation would break signatures).
    return st.synced ? st.file.bytes : rawDocument(st.doc);
  }, recovery);
}

/**
 * The bytes the attached editor started from, while its command stack holds text or
 * image edits: a document operation records them as their own history step, so they
 * stay undoable after the editor is re-attached to the operation's result.
 */
export function unrecordedEditBase(): Uint8Array | null {
  if (!isEditorAttached() || !editorStore.history.canUndo) return null;
  return editorStore.document?.openedBytes ?? null;
}

/** True while `redoneEditBytes` replays the redo stack; the replay is not a new edit. */
let replaying = false;

/**
 * The document with every edit on the attached editor's redo stack re-applied, or null
 * when there is none. A document undo records it so Redo can bring those edits back
 * after the editor is re-attached. The editor ends where it started.
 */
export async function redoneEditBytes(): Promise<Uint8Array | null> {
  const doc = editorStore.document;
  if (!isEditorAttached() || !doc || !editorStore.history.canRedo) return null;
  replaying = true;
  let bytes: Promise<Uint8Array>;
  try {
    const { undo } = editorStore.history.size();
    while (editorStore.history.canRedo) editorStore.redo();
    // `serialize` reads the document synchronously before its first await, so the
    // stack can be put back at once.
    bytes = serialize(doc);
    while (editorStore.history.size().undo > undo) editorStore.undo();
  } finally {
    replaying = false;
  }
  return await bytes;
}

// --- synchronisation with the document store -------------------------------

// Page snapshots whose revision moved need a fresh bitmap; the editor's dirty
// bit is the document's dirty bit while it is attached.
editorStore.subscribe((state) => {
  const docStore = documentStore.getState();
  if (!isEditorAttached()) return;
  const prev = lastPages;
  lastPages = state.pages;
  for (const page of state.pages) {
    const before = prev.find((p) => p.pageIndex === page.pageIndex);
    if (before && before.revision !== page.revision) {
      docStore.markPageChanged(page.pageIndex);
      pdfEdits.changed(`edit: ${onPages([page.pageIndex])}`);
      if (!replaying && !editorStore.history.canRedo) historyStore.getState().clearFuture();
    }
  }
  if (docStore.dirty !== state.dirty) docStore.setDirty(state.dirty);
});

// The viewer replaced or closed its document: whatever the editor held is gone.
documentStore.subscribe((state, previous) => {
  const editorDoc = editorStore.document;
  if (state.doc !== previous.doc && editorDoc && editorDoc.hostDocument !== state.doc) {
    detachEditor();
    const view = viewStore.getState();
    if (state.doc && (view.tool === 'edit' || view.tool === 'addText')) {
      // Same file re-opened from saved bytes: keep the user in edit mode.
      void attachToCurrentDocument();
    } else if (!state.doc) {
      exitEditMode();
    }
  }
});
