// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import '../../engine/helpers/pdfium';
import { documentStore } from '@/app/stores/documentStore';
import { currentDocumentBytes, editorStore, enterEditMode } from '@/app/editor/editorSession';
import { readPage } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { PdfDocument } from '@/engine/pdfium/document';
import { pageTextObjectFonts } from '@/engine/pdfium/text';
import { setFallbackFontSource } from '@/engine/text/config';

// Chromium's PDF output: CID TrueType subsets, one text object per glyph, with a
// word's trailing space stored in the same object as its last glyph ("0 ").
const FIXTURE = new Uint8Array(readFileSync('tests/fixtures/chromium-subset.pdf'));
const payment = () =>
  editorStore.document!.page(1).runs.find((r) => r.text.includes('Payment is due'))!;

beforeEach(async () => {
  setFallbackFontSource({
    bytes: new Uint8Array(readFileSync('assets/fonts/NotoSans-Regular.ttf')),
  });
  await documentStore.getState().openBytes({ name: 'chromium.pdf', bytes: FIXTURE });
  await enterEditMode();
  readPage(editorStore, 1);
});
afterEach(() => documentStore.getState().close());

/** Type the new text the way the editor overlay commits it: one command per keystroke. */
function typeSteps(steps: string[]): void {
  for (const step of steps) {
    const run = payment();
    editorStore.dispatch(
      new EditTextCommand({
        pageIndex: 1,
        runId: run.id,
        nextText: run.text.replace(/within \S+ days/, `within ${step} days`),
      }),
    );
  }
}

async function saved(): Promise<{ text: string; fonts: string[] }> {
  const bytes = (await currentDocumentBytes())!;
  const doc = await PdfDocument.open(bytes);
  const fonts = [...new Set(pageTextObjectFonts(doc, 1).map((f) => f.baseFont))];
  doc.dispose();
  // Poppler (another viewer) spaces words by geometry alone: a dropped space shows here.
  const text = execFileSync('pdftotext', ['-f', '2', '-l', '2', '-', '-'], {
    input: bytes,
  }).toString();
  return { text: text.split('\n').find((l) => l.includes('Payment'))!, fonts };
}

const hasPoppler = (() => {
  try {
    execFileSync('pdftotext', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe.skipIf(!hasPoppler)('replacing the characters before a trailing space', () => {
  it.each([
    ['in one step', ['14'], '14'],
    ['keystroke by keystroke', ['1', '14'], '14'],
    ['with a shorter result', ['1'], '1'],
  ])('keeps the space and the original subset font (%s)', async (_label, steps, expected) => {
    typeSteps(steps);
    const { text, fonts } = await saved();
    expect(text).toContain(`within ${expected} days of the invoice date`);
    expect(fonts.every((f) => /^[A-Z]{6}\+/.test(f))).toBe(true);
  });
});
