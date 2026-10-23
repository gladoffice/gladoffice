// SPDX-License-Identifier: Apache-2.0
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { flushSync } from 'svelte';
import '../engine/helpers/pdfium';
import { fireEvent, waitFor } from '@testing-library/dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import CommentedPageStage from '@/app/components/stage/CommentedPageStage.svelte';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { useDecorationSelectionStore } from '@/app/stores/decorationSelectionStore';
import { decorationActions } from '@/app/document/decoration-actions';
import { undoDocumentOp } from '@/app/document/runDocumentOp';
import * as decorations from '@/engine/pdfium/decoration-groups';
import { readDecorationGroups } from '@/engine/pdfium/decoration-groups';
import { readAnnotations, createAnnotation } from '@/engine/pdfium/annots';
import { PdfDocument } from '@/engine/pdfium/document';
import { initI18n, changeLanguage } from '@/app/i18n';
import { makeFixture } from '../engine/helpers/fixtures';
import * as security from '@/engine/pdfium/security';

vi.mock('@/app/render/renderQueue', () => ({
  enqueueRender: () => Promise.resolve(null),
  cancelRender() {},
  RenderCancelled: class extends Error {},
}));
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: false }));
  vi.stubGlobal('PointerEvent', MouseEvent);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.dataset.testid === 'page-stage' ? 1600 : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.dataset.testid === 'page-stage' ? 900 : 0;
  });
  useViewStore.setState({
    readingKey: null,
    facing: true,
    zoom: 1,
    zoomMode: 'custom',
    currentPage: 0,
    scrollTarget: null,
    tool: 'hand',
    tab: 'home',
  });
  const doc = await PdfDocument.open(await makeFixture('two-pages'));
  createAnnotation(doc, 0, {
    subtype: 1,
    name: 'keep-note',
    contents: 'Keep this comment',
    rect: { left: 40, bottom: 600, right: 60, top: 620 },
  });
  const bytes = doc.save();
  doc.dispose();
  await useDocumentStore.getState().openBytes({ name: 'decorated.pdf', bytes });
  expect(
    await decorationActions.watermark({
      kind: 'text',
      text: 'DRAFT',
      style: { font: 'Helvetica', size: 20, color: { r: 0, g: 0, b: 0, a: 255 } },
      opacity: 0.3,
      rotation: 0,
      position: 'center',
      pages: [0, 1],
    }),
  ).toBe(true);
});
afterEach(async () => {
  await cleanupSvelte();
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('PDF mounted decoration groups select across pages and remove through one undoable operation', async () => {
  const view = renderSvelte(CommentedPageStage, {});
  const page = view.getByTestId('page-0');
  const member = page.querySelector<HTMLElement>('[data-testid="decoration-member"]')!;
  expect(member).not.toBeNull();
  const id = member.dataset.decorationId;
  flushSync(() => {
    fireEvent.pointerDown(member, { button: 0 });
    fireEvent.click(member);
  });
  expect(view.getByTestId('page-stage').className).not.toContain('cursor-grabbing');
  expect(useDecorationSelectionStore.getState().selectedId).toBe(id);
  expect(
    view.container.querySelectorAll('[data-testid="decoration-member"][aria-pressed="true"]'),
  ).toHaveLength(2);
  const before = useHistoryStore.getState().past.length;
  flushSync(() => {
    fireEvent.click(
      [...page.querySelectorAll('button')].find((button) => button.textContent === 'Remove')!,
    );
  });
  await waitFor(() =>
    expect(readDecorationGroups(useDocumentStore.getState().doc!)).toHaveLength(0),
  );
  expect(useHistoryStore.getState().past).toHaveLength(before + 1);
  expect(readAnnotations(useDocumentStore.getState().doc!, 0)[0]!.contents).toBe(
    'Keep this comment',
  );
  await waitFor(() => expect(useDecorationSelectionStore.getState().selectedId).toBeNull());
  await undoDocumentOp();
  flushSync();
  expect(readDecorationGroups(useDocumentStore.getState().doc!)[0]!.id).toBe(id);
  expect(view.container.querySelectorAll('[data-testid="decoration-member"]')).toHaveLength(2);
});

it('PDF decoration hit targets yield to text selection and reject live permission revocation', async () => {
  const view = renderSvelte(CommentedPageStage, {});
  expect(view.container.querySelector('[data-testid="decoration-member"]')).not.toBeNull();
  flushSync(() => {
    useViewStore.getState().setTool('select');
  });
  expect(view.container.querySelector('[data-testid="decoration-member"]')).toBeNull();
  flushSync(() => {
    useViewStore.getState().setTool('hand');
  });
  const member = view.getByTestId('page-0').querySelector('[data-testid="decoration-member"]')!;
  flushSync(() => {
    fireEvent.click(member);
  });
  const before = useHistoryStore.getState().past.length;
  const permissions = security.readPermissions(useDocumentStore.getState().doc!);
  vi.spyOn(security, 'isOwnerUnlocked').mockReturnValue(false);
  vi.spyOn(security, 'readPermissions').mockReturnValue({ ...permissions, modify: false });
  flushSync(() => {
    fireEvent.click(
      [...view.getByTestId('page-0').querySelectorAll('button')].find(
        (button) => button.textContent === 'Remove',
      )!,
    );
  });
  await Promise.resolve();
  flushSync();
  flushSync();
  expect(readDecorationGroups(useDocumentStore.getState().doc!)).toHaveLength(1);
  expect(useHistoryStore.getState().past).toHaveLength(before);
  expect(useDecorationSelectionStore.getState().selectedId).not.toBeNull();
});

it('PDF decoration native reads ignore unrelated store updates and follow page revisions', () => {
  const read = vi.spyOn(decorations, 'readPageDecorationRegions');
  const view = renderSvelte(CommentedPageStage, {});
  const member = view
    .getByTestId('page-0')
    .querySelector<HTMLElement>('[data-testid="decoration-member"]')!;
  const calls = read.mock.calls.length;
  flushSync(() => fireEvent.click(member));
  expect(member).toHaveAttribute('aria-pressed', 'true');
  flushSync(() => useViewStore.setState({ night: true }));
  flushSync(() => useDocumentStore.getState().setDirty(true));
  expect(read.mock.calls.length).toBe(calls);
  flushSync(() => useDocumentStore.getState().bump(0));
  expect(read.mock.calls.length).toBe(calls + 1);
  expect(member).toHaveAttribute('aria-pressed', 'true');
});
