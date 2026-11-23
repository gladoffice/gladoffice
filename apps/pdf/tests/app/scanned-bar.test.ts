// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeAll, expect, it } from 'vitest';
import { fireEvent, screen } from '@testing-library/dom';
import { flushSync } from 'svelte';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { initI18n } from '@/app/i18n.svelte';
import ScannedBar from '@/app/components/ScannedBar.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';
import { imagesToPdf } from '@/engine/convert';

beforeAll(() => initI18n());
afterEach(async () => {
  await cleanupSvelte();
  documentStore.getState().close();
  uiStore.setState({ dialog: null });
});

const scan = () =>
  imagesToPdf([{ width: 4, height: 4, rgba: new Uint8Array(4 * 4 * 4).fill(200) }]);

it('PDF scanned document offers OCR in a bar that can be closed', async () => {
  await documentStore.getState().openBytes({ name: 'scan.pdf', bytes: await scan() });
  renderSvelte(ScannedBar, {});
  expect(screen.getByTestId('scanned-bar')).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('scanned-bar-ocr'));
  expect(uiStore.getState().dialog?.kind).toBe('ocr');
  fireEvent.click(screen.getByTestId('scanned-bar-close'));
  flushSync();
  expect(screen.queryByTestId('scanned-bar')).toBeNull();
  // opened again, it offers OCR again
  await documentStore.getState().openBytes({ name: 'scan.pdf', bytes: await scan() });
  flushSync();
  expect(screen.getByTestId('scanned-bar')).toBeInTheDocument();
});

it('PDF with text or without pictures shows no scanned bar', async () => {
  renderSvelte(ScannedBar, {});
  for (const kind of ['text', 'blank'] as const) {
    await documentStore
      .getState()
      .openBytes({ name: `${kind}.pdf`, bytes: await makeFixture(kind) });
    flushSync();
    expect(screen.queryByTestId('scanned-bar')).toBeNull();
  }
});
