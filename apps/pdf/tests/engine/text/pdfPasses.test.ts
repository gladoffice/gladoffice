// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
import { describe, expect, it } from 'vitest';
import { toLatin1 } from '@/engine/text/pdfdoc/bytes';
import { parseOps, tokenize } from '@/engine/text/pdfdoc/contentOps';
import { RawPdf } from '@/engine/text/pdfdoc/raw';
import { consolidateContents } from '@/engine/text/pdfdoc/passes/consolidateContents';
import { prepareForEditing } from '@/engine/text/pdfdoc/prepareForEditing';
import { singleContentPdf, splitContentPdf } from './pdfFixtures';

describe('content-stream tokeniser', () => {
  it('treats a parenthesised string as one token even with escapes', () => {
    const tokens = tokenize('BT (a \\) b (c) d) Tj ET');
    expect(tokens.map((t) => t.text)).toEqual(['BT', '(a \\) b (c) d)', 'Tj', 'ET']);
  });

  it('groups operands with their operator', () => {
    const ops = parseOps('1 0 0 1 20 30 cm /Sh0 sh');
    expect(ops).toHaveLength(2);
    expect(ops[0].op).toBe('cm');
    expect(ops[0].operands).toEqual(['1', '0', '0', '1', '20', '30']);
    expect(ops[1].op).toBe('sh');
    expect(ops[1].operands).toEqual(['/Sh0']);
  });

  it('does not lex the binary payload of an inline image', () => {
    const ops = parseOps('BI /W 2 ID \u0001q\u0000Q EI Q');
    expect(ops.map((o) => o.op)).toEqual(['BI', 'EI', 'Q']);
  });

  it('does not treat true/false/R as operators', () => {
    const ops = parseOps('/GS0 gs true /X Do');
    expect(ops.map((o) => o.op)).toEqual(['gs', 'Do']);
  });
});

describe('consolidateContents', () => {
  it('merges a multi-part /Contents array into a single stream', async () => {
    const original = splitContentPdf(['q 1 0 0', '1 0 0 cm', 'Q']);
    const result = await consolidateContents(original);
    expect(result?.pages).toEqual([0]);

    const pdf = await RawPdf.parse(result?.bytes as Uint8Array);
    const pageNum = pdf?.pageNumberAt(0) ?? 0;
    const body = pdf?.objectBody(pageNum) ?? '';
    expect(pdf?.contentRefs(body)).toHaveLength(1);

    const content = toLatin1((await pdf?.pageContent(pageNum)) ?? new Uint8Array());
    expect(content.replace(/\s+/g, ' ').trim()).toBe('q 1 0 0 1 0 0 cm Q');
  });

  it('separates the parts so two of them cannot fuse into one token', async () => {
    const result = await consolidateContents(splitContentPdf(['1 0 0 1 0 0', 'cm']));
    const pdf = await RawPdf.parse(result?.bytes as Uint8Array);
    const content = toLatin1(
      (await pdf?.pageContent(pdf?.pageNumberAt(0) ?? 0)) ?? new Uint8Array(),
    );
    expect(parseOps(content).map((o) => o.op)).toEqual(['cm']);
  });

  it('keeps the rewritten reference lexable when /Contents has no separator', async () => {
    const original = splitContentPdf(['q', 'Q'], true);
    expect(toLatin1(original)).toContain('/Contents[');
    const result = await consolidateContents(original);
    const pdf = await RawPdf.parse(result?.bytes as Uint8Array);
    const pageNum = pdf?.pageNumberAt(0) ?? 0;
    const body = pdf?.objectBody(pageNum) ?? '';
    // Splicing without a gap yields the single name token "/Contents5",
    // which costs the page every one of its objects.
    expect(body).not.toMatch(/\/Contents\d/);
    expect(pdf?.contentRefs(body)).toHaveLength(1);
    const content = toLatin1((await pdf?.pageContent(pageNum)) ?? new Uint8Array());
    expect(content.replace(/\s+/g, ' ').trim()).toBe('q Q');
  });

  it('leaves a single-stream document alone', async () => {
    expect(await consolidateContents(singleContentPdf())).toBeNull();
  });

  it('leaves the original bytes intact', async () => {
    const original = splitContentPdf(['q', 'Q']);
    const result = await consolidateContents(original);
    const out = result?.bytes as Uint8Array;
    expect(out.slice(0, original.length)).toEqual(original);
  });
});

describe('prepareForEditing', () => {
  it('merges split content streams on the way in', async () => {
    const out = await prepareForEditing(splitContentPdf(['q', 'Q']));
    const pdf = await RawPdf.parse(out);
    const body = pdf?.objectBody(pdf?.pageNumberAt(0) ?? 0) ?? '';
    expect(pdf?.contentRefs(body)).toHaveLength(1);
  });

  it('returns the same buffer when there is nothing to repair', async () => {
    const original = singleContentPdf();
    expect(await prepareForEditing(original)).toBe(original);
  });

  it('returns the input untouched rather than throwing on a broken file', async () => {
    const broken = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0xff, 0xfe]);
    expect(await prepareForEditing(broken)).toBe(broken);
  });
});
