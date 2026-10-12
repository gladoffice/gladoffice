// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { TextRunOverlay } from '@/app/editor/components/TextRunOverlay';
import { attachToCurrentDocument, editorStore } from '@/app/editor/editorSession';
import { readPage } from '@/engine/text/session';
import { DisplayTransform } from '@/engine/text/model/DisplayTransform';
import { useDocumentStore } from '@/app/stores/documentStore';
import { initI18n } from '@/app/i18n';

beforeEach(async () => {
  await initI18n();
  await useDocumentStore
    .getState()
    .openBytes({ name: 'text.pdf', bytes: await makeFixture('text') });
  await attachToCurrentDocument();
});

afterEach(() => {
  cleanup();
  useDocumentStore.getState().close();
});

function overlay(onMove = vi.fn(), onSelect = vi.fn()) {
  const page = readPage(editorStore, 0);
  const view = render(
    <TextRunOverlay
      run={page.runs[0]!}
      pageHeight={page.height}
      pageWidth={page.width}
      transform={DisplayTransform.fromData(page.display)}
      scale={1}
      widthMode="grow"
      selected={false}
      onSelect={onSelect}
      onEdit={() => {}}
      onMove={onMove}
    />,
  );
  const run = view.getByTestId(`pdf-editor-run-${page.runs[0]!.id}`);
  return { view, run, onMove, onSelect };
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

it('PDF text drag listeners are removed when the run unmounts mid-drag', () => {
  const { view, run, onMove, onSelect } = overlay();
  fireEvent.pointerDown(run, { ctrlKey: true, clientX: 10, clientY: 10 });
  view.unmount();
  release();
  expect(onMove).not.toHaveBeenCalled();
  expect(onSelect).not.toHaveBeenCalled();
});
