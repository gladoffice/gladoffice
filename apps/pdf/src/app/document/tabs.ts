/**
 * Multi-document tabs.
 *
 * The global stores (document, history, view, annotation/form selection)
 * always describe the ACTIVE tab, so the rest of the app keeps working on
 * "the current document". Inactive tabs are parked here: their PdfDocument
 * stays open in PDFium together with their undo history and view position,
 * and is swapped back into the stores when the tab is activated again.
 */
import { create } from 'zustand';
import { PdfDocument, type PageInfo } from '@/engine/pdfium/document';
import type { OpenedFile } from '@/platform/types';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore, type Snapshot } from '@/app/stores/historyStore';
import { useViewStore, type ZoomMode } from '@/app/stores/viewStore';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import { useUiStore } from '@/app/stores/uiStore';
import { useFormStore } from '@/app/forms/formActions';
import { currentDocumentBytes, detachEditor, editorStore, enterEditMode, exitEditMode, isEditorAttached } from '@/app/editor/editorSession';

export interface TabInfo {
  id: string;
  name: string;
  dirty: boolean;
  path?: string;
}

interface TabsState {
  tabs: TabInfo[];
  activeId: string | null;
}

export const useTabsStore = create<TabsState>(() => ({ tabs: [], activeId: null }));

/** Everything that belongs to one document while its tab is in the background. */
interface Parked {
  doc: PdfDocument;
  file: OpenedFile;
  pages: PageInfo[];
  dirty: boolean;
  password: string | undefined;
  synced: boolean;
  past: Snapshot[];
  future: Snapshot[];
  zoom: number;
  zoomMode: ZoomMode;
  currentPage: number;
  selectedPages: number[];
  /** The tab was in edit mode when it was left. */
  editing: boolean;
  findOpen: boolean;
  findQuery: string;
  formScripts: boolean;
  formScriptsHinted: boolean;
}

const parked = new Map<string, Parked>();
let nextId = 1;
/** True while this module itself rewrites the stores (suppresses the sync subscription). */
let swapping = false;

function newTabId(): string {
  return `tab-${nextId++}`;
}

/** Same file on disk (desktop path) or the same recent-files entry (web). */
function sameFile(a: OpenedFile, b: { path?: string; recentId?: string }): boolean {
  if (a.path && b.path) return a.path === b.path;
  if (a.recentId && b.recentId) return a.recentId === b.recentId;
  return false;
}

function activeFile(): OpenedFile | null {
  return useDocumentStore.getState().file;
}

/** Page revisions that no page component can have rendered yet. */
function freshRevision(extra: number[] = []): number {
  const current = useDocumentStore.getState().pageRevisions;
  return Math.max(0, ...current, ...extra) + 1;
}

function patchTab(id: string, patch: Partial<TabInfo>): void {
  useTabsStore.setState((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
}

function tabInfoFor(id: string, file: OpenedFile, dirty: boolean): TabInfo {
  return { id, name: file.name, dirty, ...(file.path ? { path: file.path } : {}) };
}

/**
 * Commit pending edit-mode changes so the document can leave the stores.
 * Text edits become one undoable step; returns false when they could not be
 * serialised (e.g. a missing font failed to load), in which case nothing moves.
 */
async function flushEditor(): Promise<{ ok: boolean; editing: boolean }> {
  const tool = useViewStore.getState().tool;
  const editing = tool === 'edit' || tool === 'addText';
  if (!isEditorAttached()) {
    if (editing) exitEditMode();
    return { ok: true, editing: false };
  }
  const st = useDocumentStore.getState();
  if (editorStore.getState().dirty && st.file) {
    const before = st.synced ? st.file.bytes : null;
    const after = await currentDocumentBytes();
    if (!after) return { ok: false, editing };
    exitEditMode();
    await useDocumentStore.getState().replaceBytes(after);
    if (before) useHistoryStore.getState().push('editText', before);
    useDocumentStore.getState().setDirty(true);
  } else {
    exitEditMode();
    detachEditor();
  }
  return { ok: true, editing };
}

/** Move the active document out of the stores (it stays open). */
async function parkActive(): Promise<boolean> {
  const { activeId } = useTabsStore.getState();
  const st = useDocumentStore.getState();
  if (!activeId || !st.doc || !st.file) return true;
  const { ok, editing } = await flushEditor();
  if (!ok) return false;
  const doc = useDocumentStore.getState();
  if (!doc.doc || !doc.file) return false;
  const view = useViewStore.getState();
  const annot = useAnnotationStore.getState();
  const history = useHistoryStore.getState();
  parked.set(activeId, {
    doc: doc.doc,
    file: doc.file,
    pages: doc.pages,
    dirty: doc.dirty,
    password: doc.password,
    synced: doc.synced,
    past: history.past,
    future: history.future,
    zoom: view.zoom,
    zoomMode: view.zoomMode,
    currentPage: view.currentPage,
    selectedPages: view.selectedPages,
    editing,
    findOpen: annot.findOpen,
    findQuery: annot.findQuery,
    formScripts: doc.formScripts,
    formScriptsHinted: doc.formScriptsHinted,
  });
  patchTab(activeId, { dirty: doc.dirty });
  return true;
}

function resetSelections(findOpen = false, findQuery = ''): void {
  useAnnotationStore.setState({ selected: null, editing: null, textSelection: null, findOpen, findQuery, findHits: [], findCurrent: -1 });
  useFormStore.getState().select(null);
}

/** Put a document into the stores without disposing whatever was there (it was parked). */
function install(state: Omit<Parked, 'editing' | 'findOpen' | 'findQuery'>, find?: { open: boolean; query: string }): void {
  const rev = freshRevision();
  useDocumentStore.setState({
    doc: state.doc,
    file: state.file,
    pages: state.pages,
    pageRevisions: state.pages.map(() => rev),
    revision: useDocumentStore.getState().revision + 1,
    dirty: state.dirty,
    password: state.password,
    synced: state.synced,
    loading: false,
    error: null,
    formScripts: state.formScripts,
    formScriptsHinted: state.formScriptsHinted,
  });
  useHistoryStore.setState({ past: state.past, future: state.future });
  useViewStore.setState({ zoom: state.zoom, zoomMode: state.zoomMode, selectedPages: state.selectedPages });
  useViewStore.getState().goToPage(state.currentPage);
  resetSelections(find?.open, find?.query);
}

function restore(id: string): void {
  const p = parked.get(id);
  if (!p) return;
  parked.delete(id);
  install(p, { open: p.findOpen, query: p.findQuery });
  useTabsStore.setState({ activeId: id });
  if (p.editing) void enterEditMode();
}

/** The tab showing `file`, if it is already open. */
export function findTabFor(file: OpenedFile): string | null {
  const { tabs, activeId } = useTabsStore.getState();
  const active = activeFile();
  if (activeId && active && sameFile(file, active)) return activeId;
  for (const tab of tabs) {
    const p = parked.get(tab.id);
    if (p && sameFile(file, p.file)) return tab.id;
  }
  return null;
}

/**
 * Open `file` in a new tab (or switch to the tab that already shows it).
 * Throws the engine's error (e.g. NEEDS_PASSWORD) without touching any tab.
 */
export async function openInNewTab(file: OpenedFile, password?: string): Promise<string | null> {
  const existing = findTabFor(file);
  if (existing) return (await activateTab(existing)) ? existing : null;
  const doc = await PdfDocument.open(file.bytes, password);
  if (!(await parkActive())) {
    doc.dispose();
    return null;
  }
  const id = newTabId();
  const view = useViewStore.getState();
  swapping = true;
  try {
    install({
      doc,
      file,
      pages: doc.allPageInfos(),
      dirty: false,
      password,
      synced: true,
      past: [],
      future: [],
      zoom: view.zoom,
      zoomMode: view.zoomMode,
      currentPage: 0,
      selectedPages: [],
      formScripts: false,
      formScriptsHinted: false,
    });
    useTabsStore.setState((s) => ({ tabs: [...s.tabs, tabInfoFor(id, file, false)], activeId: id }));
  } finally {
    swapping = false;
  }
  return id;
}

/** Bring a tab to the front. Resolves false when the switch was refused. */
export async function activateTab(id: string): Promise<boolean> {
  const { activeId, tabs } = useTabsStore.getState();
  if (id === activeId) return true;
  if (!tabs.some((t) => t.id === id) || useUiStore.getState().busy) return false;
  if (!(await parkActive())) return false;
  swapping = true;
  try {
    restore(id);
  } finally {
    swapping = false;
  }
  return true;
}

/** Cycle through the tabs (Ctrl+Tab / Ctrl+Shift+Tab). */
export function activateAdjacentTab(step: 1 | -1): Promise<boolean> {
  const { tabs, activeId } = useTabsStore.getState();
  if (tabs.length < 2) return Promise.resolve(false);
  const at = tabs.findIndex((t) => t.id === activeId);
  const next = tabs[(at + step + tabs.length) % tabs.length]!;
  return activateTab(next.id);
}

/** Close the active tab without asking (callers check for unsaved changes first). */
export function closeActiveTab(): void {
  const { tabs, activeId } = useTabsStore.getState();
  if (!activeId) {
    useDocumentStore.getState().close();
    return;
  }
  const at = tabs.findIndex((t) => t.id === activeId);
  const rest = tabs.filter((t) => t.id !== activeId);
  const next = rest[Math.min(at, rest.length - 1)];
  swapping = true;
  try {
    useDocumentStore.getState().close();
    useTabsStore.setState({ tabs: rest, activeId: null });
    if (next) restore(next.id);
  } finally {
    swapping = false;
  }
}

/** Tabs with unsaved changes (the active one first). */
export function dirtyTabIds(): string[] {
  const { tabs, activeId } = useTabsStore.getState();
  const dirty = tabs.filter((t) => (t.id === activeId ? useDocumentStore.getState().dirty : parked.get(t.id)?.dirty)).map((t) => t.id);
  return activeId && dirty.includes(activeId) ? [activeId, ...dirty.filter((id) => id !== activeId)] : dirty;
}

export function hasUnsavedTabs(): boolean {
  if (useDocumentStore.getState().doc && useDocumentStore.getState().dirty) return true;
  return dirtyTabIds().length > 0;
}

/** Test hook: forget every tab and dispose parked documents. */
export function resetTabs(): void {
  for (const p of parked.values()) p.doc.dispose();
  parked.clear();
  useTabsStore.setState({ tabs: [], activeId: null });
}

// Keep the active tab's label in step with the document store, and adopt
// documents that were opened or closed directly through the store.
useDocumentStore.subscribe((state, previous) => {
  if (swapping) return;
  const { activeId, tabs } = useTabsStore.getState();
  if (state.doc && state.file && !activeId) {
    const id = newTabId();
    useTabsStore.setState({ tabs: [...tabs, tabInfoFor(id, state.file, state.dirty)], activeId: id });
    return;
  }
  if (!state.doc && previous.doc && activeId) {
    const at = tabs.findIndex((t) => t.id === activeId);
    const rest = tabs.filter((t) => t.id !== activeId);
    useTabsStore.setState({ tabs: rest, activeId: null });
    const next = rest[Math.min(at, rest.length - 1)];
    // Not from inside this store notification: other subscribers must see the close first.
    if (next) queueMicrotask(() => {
      if (useTabsStore.getState().activeId || useDocumentStore.getState().doc) return;
      swapping = true;
      try { restore(next.id); } finally { swapping = false; }
    });
    return;
  }
  if (activeId && state.file && (state.file !== previous.file || state.dirty !== previous.dirty)) {
    const tab = tabs.find((t) => t.id === activeId);
    const info = tabInfoFor(activeId, state.file, state.dirty);
    if (tab && (tab.name !== info.name || tab.dirty !== info.dirty || tab.path !== info.path)) patchTab(activeId, info);
  }
});
