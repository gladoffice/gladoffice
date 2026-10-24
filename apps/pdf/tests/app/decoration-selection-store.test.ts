// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { documentStore } from '@/app/stores/documentStore';
import { decorationSelectionStore } from '@/app/stores/decorationSelectionStore';

const selection = decorationSelectionStore;
afterEach(() => documentStore.getState().close());
it('PDF shared decoration selection survives same-source replacement and Save As', async () => {
  const bytes = await makeFixture('text');
  await documentStore.getState().openBytes({ name: 'source.pdf', bytes });
  selection.getState().select('chosen-group');
  await documentStore.getState().replaceBytes(bytes);
  expect(selection.getState().selectedId).toBe('chosen-group');
  documentStore.getState().setFile({ name: 'renamed.pdf', bytes });
  expect(selection.getState().selectedId).toBe('chosen-group');
});
it('PDF shared decoration selection clears on a new source or disposal', async () => {
  const bytes = await makeFixture('text');
  await documentStore.getState().openBytes({ name: 'source.pdf', bytes });
  selection.getState().select('chosen-group');
  await documentStore.getState().openBytes({ name: 'source.pdf', bytes });
  expect(selection.getState().selectedId).toBeNull();
  selection.getState().select('another-group');
  documentStore.getState().close();
  expect(selection.getState().selectedId).toBeNull();
});
