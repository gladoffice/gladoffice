import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { useViewStore } from '@/app/stores/viewStore';
import { pageActions } from '@/app/document/pageActions';
import { undoDocumentOp } from '@/app/document/runDocumentOp';
import { activateAdjacentTab, activateTab, closeActiveTab, dirtyTabIds, hasUnsavedTabs, openInNewTab, resetTabs, useTabsStore } from '@/app/document/tabs';
import { editorStore, enterEditMode, isEditorAttached } from '@/app/editor/editorSession';
import { readPage } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';

afterEach(() => {
  useDocumentStore.getState().close();
  resetTabs();
  useViewStore.setState({ tool: 'hand', tab: 'home' });
});

const names = () => useTabsStore.getState().tabs.map((t) => t.name);
const active = () => useTabsStore.getState().tabs.find((t) => t.id === useTabsStore.getState().activeId)?.name;

describe('document tabs', () => {
  it('opens each document in its own tab and keeps per-tab state', async () => {
    const a = await openInNewTab({ name: 'a.pdf', bytes: await makeFixture('two-pages') });
    expect(await pageActions.rotate([0], 1)).toBe(true);
    const docA = useDocumentStore.getState().doc;
    useViewStore.setState({ zoom: 2, zoomMode: 'custom', currentPage: 1 });

    const b = await openInNewTab({ name: 'b.pdf', bytes: await makeFixture('text') });
    expect(names()).toEqual(['a.pdf', 'b.pdf']);
    expect(active()).toBe('b.pdf');
    let st = useDocumentStore.getState();
    expect(st.doc === docA).toBe(false);
    expect(st.dirty).toBe(false);
    expect(useHistoryStore.getState().past).toHaveLength(0);
    expect(useViewStore.getState().currentPage).toBe(0);

    expect(await activateTab(a!)).toBe(true);
    st = useDocumentStore.getState();
    expect(st.doc === docA).toBe(true);
    expect(st.file?.name).toBe('a.pdf');
    expect(st.dirty).toBe(true);
    expect(st.pages[0]!.rotation).toBe(1);
    expect(useHistoryStore.getState().past).toHaveLength(1);
    expect(useViewStore.getState()).toMatchObject({ zoom: 2, zoomMode: 'custom', currentPage: 1 });
    expect(await undoDocumentOp()).toBe(true);
    expect(useDocumentStore.getState().pages[0]!.rotation).toBe(0);

    expect(await activateAdjacentTab(1)).toBe(true);
    expect(useTabsStore.getState().activeId).toBe(b);
    expect(await activateAdjacentTab(1)).toBe(true);
    expect(useTabsStore.getState().activeId).toBe(a);
  });

  it('assigns fresh page revisions so a swapped-in document repaints', async () => {
    await openInNewTab({ name: 'a.pdf', bytes: await makeFixture('two-pages') });
    const first = Math.max(...useDocumentStore.getState().pageRevisions);
    await openInNewTab({ name: 'b.pdf', bytes: await makeFixture('two-pages') });
    const second = Math.min(...useDocumentStore.getState().pageRevisions);
    expect(second).toBeGreaterThan(first);
  });

  it('switches to the tab that already shows the same file', async () => {
    const bytes = await makeFixture('text');
    const a = await openInNewTab({ name: 'a.pdf', bytes, path: '/docs/a.pdf' });
    await openInNewTab({ name: 'b.pdf', bytes, path: '/docs/b.pdf' });
    expect(await openInNewTab({ name: 'a.pdf', bytes, path: '/docs/a.pdf' })).toBe(a);
    expect(names()).toEqual(['a.pdf', 'b.pdf']);
    expect(active()).toBe('a.pdf');
  });

  it('leaves every tab untouched when a document cannot be opened', async () => {
    await openInNewTab({ name: 'a.pdf', bytes: await makeFixture('two-pages') });
    const doc = useDocumentStore.getState().doc;
    await expect(openInNewTab({ name: 'bad.pdf', bytes: new Uint8Array([1, 2, 3]) })).rejects.toMatchObject({ code: 'INVALID_FILE' });
    expect(names()).toEqual(['a.pdf']);
    expect(useDocumentStore.getState().doc === doc).toBe(true);
  });

  it('closes the active tab and brings its neighbour forward', async () => {
    await openInNewTab({ name: 'a.pdf', bytes: await makeFixture('two-pages') });
    await openInNewTab({ name: 'b.pdf', bytes: await makeFixture('text') });
    await openInNewTab({ name: 'c.pdf', bytes: await makeFixture('text') });
    await activateTab(useTabsStore.getState().tabs[1]!.id);
    closeActiveTab();
    expect(names()).toEqual(['a.pdf', 'c.pdf']);
    expect(active()).toBe('c.pdf');
    expect(useDocumentStore.getState().file?.name).toBe('c.pdf');
    closeActiveTab();
    expect(active()).toBe('a.pdf');
    closeActiveTab();
    expect(names()).toEqual([]);
    expect(useDocumentStore.getState().doc).toBeNull();
  });

  it('reports unsaved tabs, active one first', async () => {
    const a = await openInNewTab({ name: 'a.pdf', bytes: await makeFixture('two-pages') });
    expect(await pageActions.rotate([0], 1)).toBe(true);
    const b = await openInNewTab({ name: 'b.pdf', bytes: await makeFixture('two-pages') });
    expect(hasUnsavedTabs()).toBe(true);
    expect(dirtyTabIds()).toEqual([a]);
    expect(useTabsStore.getState().tabs.find((t) => t.id === a)?.dirty).toBe(true);
    expect(await pageActions.rotate([0], 1)).toBe(true);
    expect(dirtyTabIds()).toEqual([b, a]);
  });

  it('adopts documents opened directly through the document store', async () => {
    await useDocumentStore.getState().openBytes({ name: 'direct.pdf', bytes: await makeFixture('text') });
    expect(names()).toEqual(['direct.pdf']);
    useDocumentStore.getState().close();
    expect(names()).toEqual([]);
  });

  it('commits pending text edits as one undoable step when leaving a tab in edit mode', async () => {
    const original = new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf'));
    const a = await openInNewTab({ name: 'fonts.pdf', bytes: original });
    await enterEditMode();
    const run = readPage(editorStore, 0).runs.find((r) => r.text.includes('quick brown fox'))!;
    editorStore.dispatch(new EditTextCommand({ pageIndex: 0, runId: run.id, nextText: run.text.replace('dog', 'cat') }));
    expect(useDocumentStore.getState().dirty).toBe(true);

    await openInNewTab({ name: 'b.pdf', bytes: await makeFixture('text') });
    expect(isEditorAttached()).toBe(false);
    expect(useViewStore.getState().tool).toBe('hand');

    await activateTab(a!);
    const st = useDocumentStore.getState();
    expect(st.dirty).toBe(true);
    const saved = await PdfDocument.open(st.file!.bytes);
    expect(extractPageText(saved, 0)).toContain('lazy cat');
    saved.dispose();
    // Returning re-enters edit mode on the committed document.
    await new Promise((r) => setTimeout(r, 50));
    expect(useViewStore.getState().tool).toBe('edit');
    expect(useHistoryStore.getState().past.map((s) => s.label)).toContain('editText');
  });
});
