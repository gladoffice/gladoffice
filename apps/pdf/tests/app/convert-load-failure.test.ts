// SPDX-License-Identifier: Apache-2.0
// PDF to Office and OCR whose code cannot load (docs/spec/quality.md, Bad networks).
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { convertActions } from '@/app/convert/convertActions';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';

vi.mock('@/engine/convert/office', () => {
  throw new TypeError('Failed to fetch dynamically imported module');
});
vi.mock('@/engine/ocr', () => {
  throw new TypeError('Failed to fetch dynamically imported module');
});
afterEach(() => {
  uiStore.setState({ errorDialog: null, busy: null });
  documentStore.getState().close();
});

it.each([
  ['PDF to Word', () => convertActions.toOffice('docx')],
  ['OCR', () => convertActions.ocr({ langs: ['en'], pages: [0], skipPagesWithText: false })],
])('%s whose code cannot load says so', async (_name, run) => {
  await documentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await makeFixture('text') });
  expect(await run()).toBeFalsy();
  expect(uiStore.getState().errorDialog).toBeTruthy();
  expect(uiStore.getState().busy).toBeNull();
});
