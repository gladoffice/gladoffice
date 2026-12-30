// SPDX-License-Identifier: Apache-2.0
// Which pages an Office export could not rebuild (docs/spec/editors/pdf.md).
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { convertActions } from '@/app/convert/convertActions';
import { initI18n } from '@/app/i18n.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { applyPdfOps } from '@/headless/apply';
import { recordToasts } from './toasts';

const { pdfToOffice } = vi.hoisted(() => ({ pdfToOffice: vi.fn() }));
vi.mock('@/engine/convert/office', () => ({ pdfToOffice }));
beforeAll(() => initI18n());
afterEach(() => documentStore.getState().close());

const most =
  'Most pages are scanned images, so they stay images in the new file. Run OCR first to get editable text.';
it.each([
  ['docx', false, [], []],
  ['docx', false, [2, 5], ['Converted to images, not editable text: page 2, 5']],
  ['pptx', true, [1], [`${most}\nConverted to images, not editable text: page 1`]],
  [
    'xlsx',
    true,
    [1, 2, 3, 5, 7, 8],
    ['Not converted to cells: page 1-3, 5, 7-8. If a page is a scan, run OCR first.'],
  ],
] as const)(
  'PDF to Office names the pages it could not rebuild (%s, mostly scans: %s, pages %j)',
  async (target, scanned, asPictures, notices) => {
    const toasts = recordToasts();
    pdfToOffice.mockResolvedValue({ bytes: new Uint8Array(1), scanned, asPictures });
    await documentStore
      .getState()
      .openBytes({ name: 'source.pdf', bytes: await makeFixture('text') });
    const deliver = vi.fn(async () => ({ ok: true }));
    expect(await convertActions.toOffice(target, { deliver })).toBe(true);
    expect(toasts.map(({ text }) => text)).toEqual(notices);
  },
);

it('PDF to Office says how many comments and marks the new file does not have', async () => {
  const toasts = recordToasts();
  pdfToOffice.mockResolvedValue({ bytes: new Uint8Array(1), scanned: false, asPictures: [] });
  const rect = { left: 72, bottom: 560, right: 330, top: 600 };
  const ops = [
    { op: 'pdf_notes_add', page: 1, rect, contents: 'Why?' },
    { op: 'pdf_textbox_add', page: 1, rect, text: 'Boxed' },
  ];
  const made = await applyPdfOps(await makeFixture('text'), ops, { readFile: readFileSync });
  if (!made.ok) throw new Error('not made');
  await documentStore.getState().openBytes({ name: 'source.pdf', bytes: made.bytes! });
  expect(await convertActions.toOffice('docx', { deliver: async () => ({ ok: true }) })).toBe(true);
  expect(toasts.map(({ text }) => text)).toEqual([
    'Comments and marks that are not in the new file: 2',
  ]);
});
