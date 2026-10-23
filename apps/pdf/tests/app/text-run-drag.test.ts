// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, within } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import { createComponentProps } from '@gladoffice/ui/svelte/component-props';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import TextRunOverlay from '@/app/editor/components/TextRunOverlay.svelte';
import { attachToCurrentDocument, editorStore } from '@/app/editor/editorSession';
import { readPage } from '@/engine/text/session';
import { DisplayTransform } from '@/engine/text/model/DisplayTransform';
import { useDocumentStore } from '@/app/stores/documentStore';
import { initI18n } from '@/app/i18n';

const mounted: ReturnType<typeof mount>[] = [];
beforeEach(async () => {
  vi.stubGlobal('PointerEvent', MouseEvent);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  await initI18n();
  await useDocumentStore
    .getState()
    .openBytes({ name: 'text.pdf', bytes: await makeFixture('text') });
  await attachToCurrentDocument();
});

afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component);
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  useDocumentStore.getState().close();
});

function overlay(onMove = vi.fn(), onSelect = vi.fn()) {
  const page = readPage(editorStore, 0);
  const target = document.body.appendChild(document.createElement('div'));
  const props = createComponentProps({
    run: page.runs[0]!,
    pageHeight: page.height,
    pageWidth: page.width,
    transform: DisplayTransform.fromData(page.display),
    scale: 1,
    widthMode: 'grow' as const,
    selected: false,
    onSelect,
    onEdit: vi.fn(),
    onMove,
  });
  const component = mount(TextRunOverlay, { target, props });
  mounted.push(component);
  flushSync();
  const view = {
    ...within(target),
    unmount: () => {
      mounted.splice(mounted.indexOf(component), 1);
      return unmount(component);
    },
  };
  const run = view.getByTestId(`pdf-editor-run-${page.runs[0]!.id}`);
  return { view, run, onMove, onSelect, props };
}

const release = () =>
  window.dispatchEvent(new MouseEvent('pointerup', { clientX: 60, clientY: 40 }));

it('PDF text drag ends on pointer cancel without moving the run', () => {
  const { run, onMove, onSelect } = overlay();
  fireEvent.pointerDown(run, { ctrlKey: true, clientX: 10, clientY: 10 });
  window.dispatchEvent(new MouseEvent('pointermove', { clientX: 60, clientY: 40 }));
  window.dispatchEvent(new MouseEvent('pointercancel'));
  release();
  expect(onMove).not.toHaveBeenCalled();
  expect(onSelect).not.toHaveBeenCalled();
});

it('PDF text drag listeners are removed when the run unmounts mid-drag', async () => {
  const { view, run, onMove, onSelect } = overlay();
  fireEvent.pointerDown(run, { ctrlKey: true, clientX: 10, clientY: 10 });
  await view.unmount();
  release();
  expect(onMove).not.toHaveBeenCalled();
  expect(onSelect).not.toHaveBeenCalled();
});
