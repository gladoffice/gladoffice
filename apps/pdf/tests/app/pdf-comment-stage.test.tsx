// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { CommentedPageStage } from '@/app/components/stage/CommentedPageStage';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { changeLanguage, i18next, initI18n } from '@/app/i18n';
import { PdfDocument } from '@/engine/pdfium/document';
import { createAnnotation, readAnnotations } from '@/engine/pdfium/annots';
import { makeFixture } from '../engine/helpers/fixtures';
import { pageActions } from '@/app/document/pageActions';
import { currentDocumentBytes } from '@/app/editor/editorSession';
import * as security from '@/engine/pdfium/security';
import { insertBlankPage } from '@/engine/pdfium/pages';
import * as spread from '@/app/view/spread';

vi.mock('@/app/view/spread', async (original) => {
  const actual = await original<typeof import('@/app/view/spread')>();
  return { ...actual, layoutRows: vi.fn(actual.layoutRows) };
});
vi.mock('@/app/render/renderQueue', () => ({
  enqueueRender: () => Promise.resolve(null),
  cancelRender() {},
  RenderCancelled: class extends Error {},
}));
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  i18next.addResourceBundle(
    'en',
    'translation',
    {
      comments: {
        marginLabel: 'Page comments',
        edit: 'Edit comment',
        saveFailed: 'The comment could not be saved. Your draft is still here.',
        unnamedThread: 'This imported comment has no persistent ID. You can read it here.',
      },
    },
    true,
    true,
  );
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: false }));
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.dataset.testid === 'page-stage' ? 1600 : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.dataset.testid === 'page-stage' ? 700 : 0;
  });
  useViewStore.setState({
    readingKey: 'office-comments',
    facing: false,
    zoom: 1,
    zoomMode: 'custom',
    currentPage: 0,
    scrollTarget: null,
    tool: 'hand',
    tab: 'home',
  });
  const doc = await PdfDocument.open(await makeFixture('two-pages'));
  for (let page = 0; page < 2; page++)
    createAnnotation(doc, page, {
      subtype: 1,
      name: `note-${page}`,
      contents: `Saved note ${page}`,
      rect: { left: 200, bottom: 500, right: 220, top: 520 },
    });
  const bytes = doc.save();
  doc.dispose();
  await useDocumentStore.getState().openBytes({ name: 'comments.pdf', bytes });
});
afterEach(() => {
  cleanup();
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('PDF mounted page comments preserve drafts through real stage layout and document replacement', async () => {
  const view = render(<CommentedPageStage />);
  const first = view.container.querySelector('[data-thread-id="0:note-0"]')!;
  act(() => {
    fireEvent.click([...first.querySelectorAll('button')].find((b) => b.textContent === 'Reply')!);
    flushSync();
  });
  const editor = first.querySelector('textarea')!;
  act(() => {
    fireEvent.input(editor, { target: { value: 'Keep this mounted draft' } });
    flushSync();
  });
  editor.focus();
  editor.setSelectionRange(2, 9);
  act(() => {
    useViewStore.setState({ facing: true, zoom: 0.75 });
  });
  await act(async () => {
    await pageActions.rotate([0], 1);
    await changeLanguage('fr');
  });
  act(() => {
    useAnnotationStore.getState().select({ pageIndex: 1, index: 0, name: 'note-1' });
  });
  expect(view.container.querySelector('[data-thread-id="0:note-0"] textarea')).toBe(editor);
  expect(editor.value).toBe('Keep this mounted draft');
  expect(editor).toHaveFocus();
  expect([editor.selectionStart, editor.selectionEnd]).toEqual([2, 9]);
  expect(
    view.getByTestId('page-0').querySelector('[data-testid="comment-margin"]'),
  ).toHaveAttribute('data-side', 'left');
  expect(view.container.querySelector('[data-thread-id="1:note-1"]')).toHaveAttribute(
    'data-selected',
    'true',
  );
  expect(first.textContent).toContain(i18next.t('common.cancel'));
  act(() => {
    const stage = view.getByTestId('page-stage');
    stage.scrollTop = 10000;
    fireEvent.scroll(stage);
  });
  expect(view.container.querySelector('[data-thread-id="0:note-0"] textarea')).toBe(editor);
});

it('PDF mounted page comments save through the current annotation pipeline and reject revoked permission', async () => {
  const view = render(<CommentedPageStage />);
  const first = view.container.querySelector('[data-thread-id="0:note-0"]')!;
  const click = (label: string) =>
    act(() => {
      fireEvent.click([...first.querySelectorAll('button')].find((b) => b.textContent === label)!);
      flushSync();
    });
  click('Reply');
  act(() => {
    fireEvent.input(first.querySelector('textarea')!, {
      target: { value: 'Saved through mounted margin' },
    });
    flushSync();
  });
  click('Reply');
  await waitFor(() =>
    expect(
      readAnnotations(useDocumentStore.getState().doc!, 0).some(
        (a) => a.contents === 'Saved through mounted margin',
      ),
    ).toBe(true),
  );
  await waitFor(() => expect(first.querySelector('textarea')).toBeNull());
  expect(useHistoryStore.getState().past).toHaveLength(1);
  click('Reply');
  act(() => {
    fireEvent.input(first.querySelector('textarea')!, { target: { value: 'Must remain a draft' } });
    flushSync();
  });
  const prior = security.readPermissions(useDocumentStore.getState().doc!);
  vi.spyOn(security, 'readPermissions').mockReturnValue({ ...prior, annotate: false });
  vi.spyOn(security, 'isOwnerUnlocked').mockReturnValue(false);
  click('Reply');
  await waitFor(() => expect(first.querySelector('[role="alert"]')).not.toBeNull());
  expect(first.querySelector('textarea')!.value).toBe('Must remain a draft');
  expect(
    readAnnotations(useDocumentStore.getState().doc!, 0).some(
      (a) => a.contents === 'Must remain a draft',
    ),
  ).toBe(false);
  expect(useHistoryStore.getState().past).toHaveLength(1);
});

it('PDF mounted margins reserve outward spread slots without dirtying document bytes', async () => {
  const before = await currentDocumentBytes();
  const view = render(<CommentedPageStage />);
  act(() => {
    useViewStore.setState({ facing: true });
  });
  const first = view.getByTestId('page-0').parentElement!;
  const second = view.getByTestId('page-1').parentElement!;
  expect(first.style.top).toBe(second.style.top);
  expect(parseFloat(first.style.left)).toBeGreaterThanOrEqual(304);
  expect(
    view.getByTestId('page-1').querySelector('[data-testid="comment-margin"]'),
  ).toHaveAttribute('data-side', 'right');
  expect(await currentDocumentBytes()).toEqual(before);
  expect(useDocumentStore.getState().dirty).toBe(false);
});

it('PDF mounted imported comments gain persistent identity before a real reply and reset drafts for a new source', async () => {
  const doc = await PdfDocument.open(await makeFixture('blank'));
  createAnnotation(doc, 0, {
    subtype: 1,
    name: '',
    contents: 'Imported without a name',
    rect: { left: 40, bottom: 500, right: 60, top: 520 },
  });
  const bytes = doc.save();
  doc.dispose();
  await useDocumentStore.getState().openBytes({ name: 'imported.pdf', bytes });
  const view = render(<CommentedPageStage />);
  const anonymous = view.container.querySelector('[data-thread-id="0:@0"]')!;
  act(() => {
    fireEvent.click(
      [...anonymous.querySelectorAll('button')].find((button) => button.textContent === 'Reply')!,
    );
    flushSync();
  });
  await waitFor(() =>
    expect(readAnnotations(useDocumentStore.getState().doc!, 0)[0]!.name).not.toBe(''),
  );
  await waitFor(() => expect(view.getByTestId('margin-editor')).toBeVisible());
  expect(useHistoryStore.getState().past).toHaveLength(1);
  const name = readAnnotations(useDocumentStore.getState().doc!, 0)[0]!.name;
  const card = view.container.querySelector(`[data-thread-id="0:${name}"]`)!;
  act(() => {
    fireEvent.input(view.getByTestId('margin-editor'), {
      target: { value: 'A real imported reply' },
    });
    flushSync();
  });
  act(() => {
    fireEvent.click(
      [...card.querySelectorAll('button')].find((button) => button.textContent === 'Reply')!,
    );
    flushSync();
  });
  await waitFor(() =>
    expect(
      readAnnotations(useDocumentStore.getState().doc!, 0).find(
        (annotation) => annotation.inReplyTo === name,
      )?.contents,
    ).toBe('A real imported reply'),
  );
  await waitFor(() => expect(card.querySelector('textarea')).toBeNull());
  act(() => {
    fireEvent.click(
      [...card.querySelectorAll('button')].find((button) => button.textContent === 'Reply')!,
    );
    flushSync();
  });
  act(() => {
    fireEvent.input(view.getByTestId('margin-editor'), { target: { value: 'Old source draft' } });
    flushSync();
  });
  const saved = useDocumentStore.getState().file!.bytes;
  await act(async () => {
    await useDocumentStore.getState().openBytes({ name: 'new-session.pdf', bytes: saved });
  });
  expect(view.queryByTestId('margin-editor')).toBeNull();
  expect(view.container.textContent).not.toContain('Old source draft');
});

it('PDF mounted signature fields open QuickSign with the exact captured document target', async () => {
  const { addSignatureField } = await import('@/engine/sign');
  const { useUiStore } = await import('@/app/stores/uiStore');
  const bytes = await addSignatureField(
    await makeFixture('blank'),
    0,
    { left: 100, bottom: 400, right: 300, top: 480 },
    'Approval',
  );
  await useDocumentStore.getState().openBytes({ name: 'signature.pdf', bytes });
  const document = useDocumentStore.getState().doc;
  const view = render(<CommentedPageStage />);
  act(() => {
    fireEvent.click(view.getByTestId('fill-0-0'));
  });
  const dialog = useUiStore.getState().dialog;
  expect(dialog?.kind).toBe('quickSign');
  expect((dialog?.payload?.target as { document: unknown }).document).toBe(document);
  expect(dialog?.payload?.target).toMatchObject({
    field: { pageIndex: 0, index: 0, name: 'Approval' },
  });
  useUiStore.getState().closeDialog();
});

it('PDF comment margins read every page without keeping its pages loaded', async () => {
  const doc = await PdfDocument.open(await makeFixture('blank'));
  for (let page = 1; page < 60; page++) insertBlankPage(doc, page, { width: 595, height: 842 });
  createAnnotation(doc, 45, {
    subtype: 1,
    name: 'late-note',
    contents: 'On page 46',
    rect: { left: 200, bottom: 500, right: 220, top: 520 },
  });
  const bytes = doc.save();
  doc.dispose();
  await useDocumentStore.getState().openBytes({ name: 'long.pdf', bytes });
  const opened = useDocumentStore.getState().doc!;
  const view = render(<CommentedPageStage />);
  expect(view.container.querySelector('[data-thread-id="45:late-note"]')).not.toBeNull();
  expect(opened.loadedPageIndices().length).toBeLessThan(10);
});

it('PDF comment margins keep their layout when an unrelated selection changes', () => {
  render(<CommentedPageStage />);
  const layoutRows = vi.mocked(spread.layoutRows);
  const calls = layoutRows.mock.calls.length;
  act(() => {
    useAnnotationStore.getState().select({ pageIndex: 1, index: 0, name: 'note-1' });
  });
  expect(layoutRows.mock.calls.length).toBe(calls);
});

it('PDF comment anchors on every page release offscreen pages and preserve visible comments', async () => {
  const doc = await PdfDocument.open(await makeFixture('blank'));
  for (let page = 1; page < 60; page++) insertBlankPage(doc, page, { width: 595, height: 842 });
  for (let page = 0; page < 60; page++)
    createAnnotation(doc, page, {
      subtype: 1,
      name: `page-note-${page}`,
      contents: `Comment on page ${page + 1}`,
      rect: { left: 200, bottom: 500, right: 220, top: 520 },
    });
  const bytes = doc.save();
  doc.dispose();
  await useDocumentStore.getState().openBytes({ name: 'all-pages-commented.pdf', bytes });
  const opened = useDocumentStore.getState().doc!;
  opened.page(0);
  const view = render(<CommentedPageStage />);
  expect(view.container.querySelector('[data-thread-id="0:page-note-0"]')?.textContent).toContain(
    'Comment on page 1',
  );
  expect(view.container.querySelector('[data-thread-id="59:page-note-59"]')?.textContent).toContain(
    'Comment on page 60',
  );
  expect(opened.loadedPageIndices()).toContain(0);
  expect(opened.loadedPageIndices().length).toBeLessThan(10);
  act(() => useViewStore.setState({ zoom: 0.75 }));
  expect(opened.loadedPageIndices().length).toBeLessThan(10);
});
