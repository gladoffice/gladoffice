// SPDX-License-Identifier: Apache-2.0
// Cancel while the code of a conversion still downloads (docs/spec/editors/pdf.md).
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { convertActions } from '@/app/convert/convertActions';
import { initI18n } from '@/app/i18n.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { uiStore } from '@/app/stores/uiStore';

// a download that never ends
vi.mock('@/engine/convert/office', () => new Promise(() => {}));
vi.mock('@/engine/ocr', () => new Promise(() => {}));
beforeAll(() => initI18n());
afterEach(() => {
  uiStore.setState({ errorDialog: null, busy: null });
  documentStore.getState().close();
});

it.each([
  ['PDF to Word', () => convertActions.toOffice('docx')],
  ['OCR', () => convertActions.ocr({ langs: ['en'], pages: [0], skipPagesWithText: false })],
])('Cancel ends %s at once while its code downloads', async (_name, run) => {
  await documentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await makeFixture('text') });
  const done = run();
  await vi.waitFor(() => expect(uiStore.getState().busyCancel).toBeTruthy());
  uiStore.getState().busyCancel!();
  expect(await done).toBeFalsy();
  expect(uiStore.getState()).toMatchObject({ busy: null, busyCancel: null, errorDialog: null });
  expect(historyStore.getState().past).toHaveLength(0);
});
