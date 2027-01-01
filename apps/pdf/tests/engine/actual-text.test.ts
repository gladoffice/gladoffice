// SPDX-License-Identifier: Apache-2.0
// Ligatures and the syllables of Indian scripts carry their letters in an /ActualText. After an edit
// other readers must still find them where they stand (docs/spec/editors/pdf.md, What an edit keeps
// of its page).
import './helpers/pdfium';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { SetColourCommand } from '@/engine/text/commands/SetColourCommand';
import { PdfiumSave } from '@/engine/text/pdfium/PdfiumSave';
import { finishSave } from '@/engine/pdfdoc/finish-save';
import { close, open, runs } from './text/cov-obj-helpers';

const MAKERS = {
  'the ligatures of Chromium': 'chromium-subset.pdf',
  'the syllables of LibreOffice': 'libreoffice-hindi.pdf',
};

const hasPoppler = (() => {
  try {
    execFileSync('pdftotext', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

/** The file after the last text of its first page became red, as PDFium writes it and as saved. */
async function edited(bytes: Uint8Array) {
  const session = await open(bytes);
  const { id } = runs(session).at(-1)!;
  const nextFill = { r: 220, g: 0, b: 0, a: 255 };
  session.store.dispatch(new SetColourCommand({ pageIndex: 0, runId: id, nextFill }));
  const raw = PdfiumSave.raw(session.doc, false);
  const written = raw.bytes.slice();
  const saved = finishSave(raw);
  close(session);
  return { written, saved };
}

const read = (bytes: Uint8Array) =>
  execFileSync('pdftotext', ['-l', '1', '-', '-'], { input: bytes }).toString().split(/\s+/).sort();

it.skipIf(!hasPoppler).each(Object.entries(MAKERS))(
  'another reader finds %s where they stand',
  async (_, file) => {
    const bytes = new Uint8Array(readFileSync(`tests/fixtures/${file}`));
    const { written, saved } = await edited(bytes);
    expect(read(written)).not.toEqual(read(bytes));
    expect(read(saved)).toEqual(read(bytes));
  },
);

it.each(Object.entries(MAKERS))('the page reads the same with %s', async (_, file) => {
  const { written, saved } = await edited(new Uint8Array(readFileSync(`tests/fixtures/${file}`)));
  const [before, after] = await Promise.all([written, saved].map((each) => PdfDocument.open(each)));
  expect(extractPageText(after!, 0)).toBe(extractPageText(before!, 0));
  before!.dispose();
  after!.dispose();
});
