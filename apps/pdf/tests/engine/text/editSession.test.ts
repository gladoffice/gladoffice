// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import '../helpers/pdfium';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText, pageTextObjectFonts } from '@/engine/pdfium/text';
import { openForEditing, readPage, serialize } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { setFallbackFontSource } from '@/engine/text/config';
import { ensureFontsForText } from '@/engine/fonts/fallback';
import { toLatin1 } from '@/engine/text/pdfdoc/bytes';

const ORIGINAL = new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf'));

beforeAll(() => {
  setFallbackFontSource({
    bytes: new Uint8Array(readFileSync('assets/fonts/NotoSans-Regular.ttf')),
  });
});

describe('editing a subset-font document', () => {
  it('reads the runs with their subset fonts', async () => {
    const { store, pdf } = await openForEditing(ORIGINAL);
    const page = readPage(store, 0);
    const fox = page.runs.find((r) => r.text.includes('quick brown fox'));
    expect(fox).toBeDefined();
    expect(fox!.fontId).toMatch(/DejaVu/);
    expect(page.runs.length).toBe(3);
    pdf.dispose();
  });

  it('edits a run and keeps its original font (no substitute, no new font program)', async () => {
    const { store, doc, pdf } = await openForEditing(ORIGINAL);
    const page = readPage(store, 0);
    const fox = page.runs.find((r) => r.text.includes('quick brown fox'))!;
    store.dispatch(
      new EditTextCommand({
        pageIndex: 0,
        runId: fox.id,
        nextText: fox.text.replace('lazy dog', 'lazy cat'),
      }),
    );
    expect(store.getState().dirty).toBe(true);
    const saved = await serialize(doc);
    pdf.dispose();

    // A full rewrite stays about the same size and carries exactly the three
    // original font programs: nothing substituted, nothing re-embedded.
    expect(saved.length).toBeLessThan(ORIGINAL.length * 1.2);
    const text = toLatin1(saved);
    expect((text.match(/\/Length1/g) ?? []).length).toBe(3);
    expect(text).not.toMatch(/Helvetica|Noto/);

    const reopened = await PdfDocument.open(saved);
    const pageText = extractPageText(reopened, 0);
    expect(pageText).toContain('lazy cat');
    expect(pageText).not.toContain('lazy dog');
    const fonts = pageTextObjectFonts(reopened, 0);
    expect(fonts.length).toBeGreaterThan(0);
    for (const f of fonts) {
      expect(f.baseFont).toMatch(/DejaVuSans|LiberationSerif/);
      expect(f.embedded).toBe(true);
    }
    reopened.dispose();
  });

  it('embeds the bundled fallback only for glyphs the subset lacks', async () => {
    const { store, doc, pdf } = await openForEditing(ORIGINAL);
    const page = readPage(store, 0);
    const fox = page.runs.find((r) => r.text.includes('quick brown fox'))!;
    // Cyrillic is outside the DejaVu subset and outside base-14 Latin-1, so the
    // word must be re-emitted in a subset of the bundled Noto Sans; the rest stays DejaVu.
    const nextText = fox.text.replace('dog', 'дог');
    await ensureFontsForText(nextText);
    store.dispatch(new EditTextCommand({ pageIndex: 0, runId: fox.id, nextText }));
    const saved = await serialize(doc);
    pdf.dispose();
    const text = toLatin1(saved);
    expect((text.match(/\/Length1/g) ?? []).length).toBe(4);

    const reopened = await PdfDocument.open(saved);
    expect(extractPageText(reopened, 0)).toContain('lazy дог');
    const fonts = pageTextObjectFonts(reopened, 0);
    expect(fonts.some((f) => /DejaVuSans/.test(f.baseFont))).toBe(true);
    expect(fonts.some((f) => /Noto/i.test(f.baseFont) || /Noto/i.test(f.family))).toBe(true);
    reopened.dispose();
  });

  it('appends a revision when the document carries a signature', async () => {
    const signed = new Uint8Array(readFileSync('tests/fixtures/stirling/signed-sample.pdf'));
    const { store, doc, pdf, prepared } = await openForEditing(signed);
    const page = readPage(store, 0);
    const run = page.runs[0]!;
    store.dispatch(new EditTextCommand({ pageIndex: 0, runId: run.id, nextText: run.text + '!' }));
    const saved = await serialize(doc);
    pdf.dispose();
    expect(saved.length).toBeGreaterThan(prepared.length);
    expect(
      Buffer.compare(Buffer.from(saved.subarray(0, prepared.length)), Buffer.from(prepared)),
    ).toBe(0);
    const reopened = await PdfDocument.open(saved);
    expect(reopened.m.FPDF_GetSignatureCount(reopened.handle)).toBe(1);
    expect(extractPageText(reopened, 0)).toContain(run.text + '!');
    reopened.dispose();
  });

  it('undo restores the original text and a pristine document saves its own bytes', async () => {
    const { store, pdf } = await openForEditing(ORIGINAL);
    const page = readPage(store, 0);
    const fox = page.runs.find((r) => r.text.includes('quick brown fox'))!;
    store.dispatch(new EditTextCommand({ pageIndex: 0, runId: fox.id, nextText: 'Changed' }));
    store.undo();
    const after = store.getState().pages[0]!.runs.find((r) => r.id === fox.id)!;
    expect(after.text).toBe(fox.text);
    expect(store.getState().dirty).toBe(false);
    pdf.dispose();

    const untouched = await openForEditing(ORIGINAL);
    expect(await serialize(untouched.doc)).toBe(untouched.prepared);
    untouched.pdf.dispose();
  });
});
