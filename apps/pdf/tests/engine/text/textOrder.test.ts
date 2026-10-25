// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import '../helpers/pdfium';
import { openForEditing, readPage, serialize } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { InsertTextCommand } from '@/engine/text/commands/InsertTextCommand';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';

describe('edited text reading order', () => {
  it('places a new heading before the existing body and keeps undo/redo consistent', async () => {
    const { store, doc, pdf } = await openForEditing(
      new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf')),
    );
    readPage(store, 0);
    store.dispatch(new InsertTextCommand({ pageIndex: 0, x: 50, y: 825, text: 'New heading' }));
    const text = async () => {
      const saved = await PdfDocument.open(await serialize(doc));
      try {
        return extractPageText(saved, 0).trim();
      } finally {
        saved.dispose();
      }
    };
    expect(await text()).toMatch(/^New heading/);
    store.undo();
    expect(await text()).not.toContain('New heading');
    store.redo();
    expect(await text()).toMatch(/^New heading/);
    store.clearDocument();
    pdf.dispose();
  });
  it('keeps inserted words between their neighbours after save, undo and redo', async () => {
    const bytes = new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf'));
    const { store, doc, pdf } = await openForEditing(bytes);
    const page = readPage(store, 0);
    const run = page.runs.find((r) => r.text.includes('quick brown fox'))!;
    const nextText = run.text.replace('brown fox', 'brown clever fox');
    store.dispatch(new EditTextCommand({ pageIndex: 0, runId: run.id, nextText }));
    const text = async () => {
      const saved = await PdfDocument.open(await serialize(doc));
      try {
        return extractPageText(saved, 0).replace(/\s+/g, ' ');
      } finally {
        saved.dispose();
      }
    };
    expect(await text()).toContain('quick brown clever fox');
    store.undo();
    expect(await text()).toContain('quick brown fox');
    store.redo();
    expect(await text()).toContain('quick brown clever fox');
    store.clearDocument();
    pdf.dispose();
  });
});
