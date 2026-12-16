// SPDX-License-Identifier: Apache-2.0
// The PDF fixes from the Alpha trial of 2026-12-11 (docs/spec/pdf-agent.md, Command line and
// MCP; docs/spec/conversions.md, What a PDF conversion loses).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyPdfOps, type PdfApplyEnv } from '@/headless/apply';
import { pdfConversionLosses, pdfPagePixels } from '@/headless/convert';
import { readPdfSections } from '@/headless/read-sections';
import { readFields } from '@/engine/pdfium/forms';
import { calloutEnd } from '@/engine/pdfium/annots';
import { PdfDocument } from '@/engine/pdfium/document';
import { makeFixture } from './helpers/fixtures';
import { formScriptPdf, SAMPLE_FIELDS } from './helpers/formScriptFixture';

const env: PdfApplyEnv = { readFile: readFileSync };

async function apply(bytes: Uint8Array, ops: unknown[], more: Partial<PdfApplyEnv> = {}) {
  const result = await applyPdfOps(bytes, ops, { ...env, ...more });
  if (!result.ok) throw new Error(JSON.stringify(result.failure));
  return result;
}

const box = { left: 72, bottom: 560, right: 330, top: 600 };
const notes = (bytes: Uint8Array) =>
  readPdfSections(bytes, { pages: [1], sections: ['notes'] }).then(
    (out) => out.notes as { subtype: string; author: string }[],
  );

describe('PDF trial fixes', () => {
  it('a fill warns which fields have calculation or validation scripts that did not run', async () => {
    const bytes = formScriptPdf(SAMPLE_FIELDS);
    const doc = await PdfDocument.open(bytes);
    const age = readFields(doc, 0).find((f) => f.name === 'age')!;
    doc.dispose();
    const result = await apply(bytes, [
      { op: 'pdf_fields_set', page: 1, fieldIndex: age.index, name: 'age', value: '150' },
    ]);
    expect(result.warnings).toEqual([
      {
        code: 'form_scripts_not_run',
        message: expect.stringMatching(
          /total \(calculation\), double \(calculation\), age \(validation\)/,
        ),
      },
    ]);
    // a form without scripts fills without the warning
    const plain = formScriptPdf([{ name: 'a' }]);
    const quiet = await apply(plain, [
      { op: 'pdf_fields_set', page: 1, fieldIndex: 0, name: 'a', value: '1' },
    ]);
    expect(quiet.warnings).toEqual([]);
  });

  it('a callout is a clear box whose line reaches pointTo', async () => {
    const result = await apply(await makeFixture('blank'), [
      { op: 'pdf_textbox_add', page: 1, rect: box, text: 'Note', pointTo: { x: 200, y: 700 } },
    ]);
    // 72 dpi: a pixel per point, y counted from the top of the 842 pt page
    await pdfPagePixels(result.bytes!, 72, (page) => {
      const at = (x: number, y: number) => {
        const i = ((842 - y) * page.width + x) * 4;
        return page.rgba[i]! + page.rgba[i + 1]! + page.rgba[i + 2]!;
      };
      // inside the box, away from its text: white, not filled
      expect(at(250, 570)).toBeGreaterThan(700);
      // the box's border and the line near the point are dark
      expect(Math.min(at(250, 559), at(250, 560), at(250, 561))).toBeLessThan(300);
      expect(Math.min(at(200, 690), at(199, 690), at(201, 690))).toBeLessThan(300);
    });
    // the reader gives the box, not the rectangle widened for the line
    const [read] = (await readPdfSections(result.bytes!, { pages: [1], sections: ['notes'] }))
      .notes as { rect: typeof box }[];
    for (const side of ['left', 'bottom', 'right', 'top'] as const)
      expect(read!.rect[side]).toBeCloseTo(box[side], 1);
  });

  it("a callout's line meets the side nearest to its point, not the nearest side's middle", () => {
    // just above the left part of a wide box: the top is nearest, the left side's middle is not
    expect(calloutEnd(box, { x: 110, y: 620 })).toEqual({ x: 201, y: 600 });
    expect(calloutEnd(box, { x: 20, y: 580 })).toEqual({ x: 72, y: 580 });
    expect(calloutEnd(box, { x: 200, y: 500 })).toEqual({ x: 201, y: 560 });
  });

  it('a resized callout keeps its tip and its line meets the new box', async () => {
    const made = await apply(await makeFixture('blank'), [
      { op: 'pdf_textbox_add', page: 1, rect: box, text: 'Note', pointTo: { x: 200, y: 700 } },
    ]);
    const [note] = (await readPdfSections(made.bytes!, { pages: [1], sections: ['notes'] }))
      .notes as { name: string }[];
    const resized = await apply(made.bytes!, [
      { op: 'pdf_annotation_update', page: 1, name: note!.name, rect: { ...box, top: 570 } },
    ]);
    await pdfPagePixels(resized.bytes!, 72, (page) => {
      const dark = (x: number, y: number) =>
        Math.min(
          ...[x - 1, x, x + 1].map((px) => {
            const i = ((842 - y) * page.width + px) * 4;
            return page.rgba[i]! + page.rgba[i + 1]! + page.rgba[i + 2]!;
          }),
        ) < 300;
      // the tip is not clipped, and the line runs on down to the box's new top
      expect(dark(200, 690)).toBe(true);
      expect(dark(200, 580)).toBe(true);
    });
  });

  it('new annotations carry the author given, else AI', async () => {
    const note = { op: 'pdf_notes_add', page: 1, rect: box, contents: 'Why?' };
    const named = await apply(await makeFixture('blank'), [note], { author: 'Ada Lovelace' });
    expect((await notes(named.bytes!))[0]!.author).toBe('Ada Lovelace');
    const plain = await apply(await makeFixture('blank'), [note]);
    expect((await notes(plain.bytes!))[0]!.author).toBe('AI');
  });

  it('pdf read names annotation types', async () => {
    const result = await apply(await makeFixture('text'), [
      { op: 'pdf_markup_add', pages: [1], query: 'One', type: 'highlight' },
      { op: 'pdf_notes_add', page: 1, rect: box, contents: 'Why?' },
      { op: 'pdf_textbox_add', page: 1, rect: box, text: 'Boxed' },
    ]);
    expect((await notes(result.bytes!)).map((n) => n.subtype)).toEqual([
      'Highlight',
      'Text',
      'FreeText',
    ]);
    expect(await pdfConversionLosses(result.bytes!)).toEqual({
      annotations: { Highlight: 1, Text: 1, FreeText: 1 },
      fields: 0,
      choices: 0,
    });
    expect((await pdfConversionLosses(formScriptPdf(SAMPLE_FIELDS))).fields).toBe(5);
  });
});
