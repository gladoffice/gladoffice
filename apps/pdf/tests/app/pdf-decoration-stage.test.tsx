// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { CommentedPageStage } from '@/app/components/stage/CommentedPageStage';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { useDecorationSelectionStore } from '@/app/stores/decorationSelectionStore';
import { decorationActions } from '@/app/document/decoration-actions';
import { undoDocumentOp } from '@/app/document/runDocumentOp';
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
afterEach(() => {
  cleanup();
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('PDF mounted decoration groups select across pages and remove through one undoable operation', async () => {
  const view = render(<CommentedPageStage />);
  const page = view.getByTestId('page-0');
  const member = page.querySelector<HTMLElement>('[data-testid="decoration-member"]')!;
  expect(member).not.toBeNull();
  const id = member.dataset.decorationId;
  act(() => {
    fireEvent.pointerDown(member, { button: 0 });
    fireEvent.click(member);
    flushSync();
  });
  expect(view.getByTestId('page-stage').className).not.toContain('cursor-grabbing');
  expect(useDecorationSelectionStore.getState().selectedId).toBe(id);
  expect(
    view.container.querySelectorAll('[data-testid="decoration-member"][aria-pressed="true"]'),
  ).toHaveLength(2);
  const before = useHistoryStore.getState().past.length;
  act(() => {
    fireEvent.click(
      [...page.querySelectorAll('button')].find((button) => button.textContent === 'Remove')!,
    );
    flushSync();
  });
  await waitFor(() =>
    expect(readDecorationGroups(useDocumentStore.getState().doc!)).toHaveLength(0),
  );
  expect(useHistoryStore.getState().past).toHaveLength(before + 1);
  expect(readAnnotations(useDocumentStore.getState().doc!, 0)[0]!.contents).toBe(
    'Keep this comment',
  );
  expect(useDecorationSelectionStore.getState().selectedId).toBeNull();
  await act(async () => {
    await undoDocumentOp();
  });
  expect(readDecorationGroups(useDocumentStore.getState().doc!)[0]!.id).toBe(id);
  expect(view.container.querySelectorAll('[data-testid="decoration-member"]')).toHaveLength(2);
});

it('PDF decoration hit targets yield to text selection and reject live permission revocation', async () => {
  const view = render(<CommentedPageStage />);
  expect(view.container.querySelector('[data-testid="decoration-member"]')).not.toBeNull();
  act(() => {
    useViewStore.getState().setTool('select');
  });
  expect(view.container.querySelector('[data-testid="decoration-member"]')).toBeNull();
  act(() => {
    useViewStore.getState().setTool('hand');
  });
  const member = view.getByTestId('page-0').querySelector('[data-testid="decoration-member"]')!;
  act(() => {
    fireEvent.click(member);
    flushSync();
  });
  const before = useHistoryStore.getState().past.length;
  const permissions = security.readPermissions(useDocumentStore.getState().doc!);
  vi.spyOn(security, 'isOwnerUnlocked').mockReturnValue(false);
  vi.spyOn(security, 'readPermissions').mockReturnValue({ ...permissions, modify: false });
  act(() => {
    fireEvent.click(
      [...view.getByTestId('page-0').querySelectorAll('button')].find(
        (button) => button.textContent === 'Remove',
      )!,
    );
    flushSync();
  });
  await act(async () => {
    await Promise.resolve();
    flushSync();
  });
  expect(readDecorationGroups(useDocumentStore.getState().doc!)).toHaveLength(1);
  expect(useHistoryStore.getState().past).toHaveLength(before);
  expect(useDecorationSelectionStore.getState().selectedId).not.toBeNull();
});
