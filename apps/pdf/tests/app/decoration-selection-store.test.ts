// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useDecorationSelectionStore } from '@/app/stores/decorationSelectionStore';

const selection = useDecorationSelectionStore;
afterEach(() => useDocumentStore.getState().close());
it('PDF shared decoration selection survives same-source replacement and Save As', async () => {
  const bytes = await makeFixture('text');
  await useDocumentStore.getState().openBytes({ name: 'source.pdf', bytes });
  selection.getState().select('chosen-group');
  await useDocumentStore.getState().replaceBytes(bytes);
  expect(selection.getState().selectedId).toBe('chosen-group');
  useDocumentStore.getState().setFile({ name: 'renamed.pdf', bytes });
  expect(selection.getState().selectedId).toBe('chosen-group');
});
it('PDF shared decoration selection clears on a new source or disposal', async () => {
  const bytes = await makeFixture('text');
  await useDocumentStore.getState().openBytes({ name: 'source.pdf', bytes });
  selection.getState().select('chosen-group');
  await useDocumentStore.getState().openBytes({ name: 'source.pdf', bytes });
  expect(selection.getState().selectedId).toBeNull();
  selection.getState().select('another-group');
  useDocumentStore.getState().close();
  expect(selection.getState().selectedId).toBeNull();
});
