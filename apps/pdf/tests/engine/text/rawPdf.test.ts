// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
import { describe, expect, it } from 'vitest';
import { fromLatin1, toLatin1, undoPngPredictor } from '@/engine/text/pdfdoc/bytes';
import { RawPdf } from '@/engine/text/pdfdoc/raw';
import { appendRevision } from '@/engine/text/pdfdoc/revision';
import {
  buildClassicPdf,
  buildXrefStreamPdf,
  singleContentPdf,
  splitContentPdf,
  streamBody,
} from './pdfFixtures';

describe('RawPdf.parse', () => {
  it('indexes objects and resolves the catalogue of a classic-xref file', async () => {
    const pdf = await RawPdf.parse(singleContentPdf());
    expect(pdf).not.toBeNull();
    expect(pdf?.rootNum).toBe(1);
    expect(pdf?.usesXrefStream).toBe(false);
    expect(pdf?.objectBody(1)).toContain('/Type /Catalog');
  });

  it('finds the catalogue of a cross-reference-stream file, which has no trailer keyword', async () => {
    const bytes = buildXrefStreamPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
        { num: 3, body: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>' },
        { num: 4, body: streamBody('', 'q Q') },
      ],
      1,
    );
    expect(toLatin1(bytes)).not.toContain('trailer');
    const pdf = await RawPdf.parse(bytes);
    expect(pdf?.rootNum).toBe(1);
    expect(pdf?.usesXrefStream).toBe(true);
  });

  it.each([buildClassicPdf, buildXrefStreamPdf])(
    'reads the root, the ID, the encryption and the object count from trailers, not from an attached file (%o)',
    async (build) => {
      const attached =
        'trailer\n<< /Size 900000 /Root 7 0 R /Encrypt 8 0 R /ID [<00> <00>] >>\nstartxref\n0\n';
      const file = build(
        [
          { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
          { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
          { num: 3, body: '<< /Type /Page /Parent 2 0 R >>' },
          { num: 4, body: streamBody('/Params << /Size 20000000 >>', attached) },
        ],
        1,
      );
      const highest = build === buildClassicPdf ? 4 : 5;
      // in the file, and in a revision after its trailer
      const first = (await RawPdf.parse(file))!;
      const added = { num: 4, body: fromLatin1(streamBody('', attached)) };
      for (const pdf of [first, (await RawPdf.parse(appendRevision(first, [added])!))!]) {
        expect(pdf.rootNum).toBe(1);
        expect(pdf.trailerId).toBe('[<AABB> <AABB>]');
        expect(pdf.encrypted).toBe(false);
        expect(pdf.highestObjectNumber).toBe(pdf === first ? highest : 2 * highest - 4);
      }
    },
  );

  it('numbers past an earlier revision that counted more objects than the newest', async () => {
    const old = fromLatin1(toLatin1(singleContentPdf()).replace('/Size 6', '/Size 60'));
    const added = appendRevision((await RawPdf.parse(old))!, [{ num: 5, body: fromLatin1('1') }])!;
    const text = toLatin1(added);
    const at = text.lastIndexOf('/Size 60');
    const newest = `${text.slice(0, at)}/Size 6${text.slice(at + 8)}`;
    expect((await RawPdf.parse(fromLatin1(newest)))?.highestObjectNumber).toBe(59);
  });

  it('finds the catalogue of a file whose startxref points nowhere', async () => {
    const lost = toLatin1(singleContentPdf()).replace(/startxref\n\d+/, 'startxref\n7');
    const pdf = await RawPdf.parse(fromLatin1(lost));
    expect(pdf?.rootNum).toBe(1);
    expect(pdf?.trailerId).toBe('[<AABB> <AABB>]');
  });

  it('returns null for bytes that are not a PDF', async () => {
    expect(await RawPdf.parse(fromLatin1('not a pdf at all'))).toBeNull();
  });

  it('takes the last definition of an object, so an appended revision wins', async () => {
    const base = (await RawPdf.parse(singleContentPdf()))!;
    const body = fromLatin1('<< /Type /Catalog /Pages 2 0 R /Marker true >>');
    const updated = appendRevision(base, [{ num: 1, body }])!;
    // without the chain too
    const lost = toLatin1(updated).replace(/startxref\n\d+(?=\n%%EOF\n$)/, 'startxref\n7');
    for (const bytes of [updated, fromLatin1(lost)])
      expect((await RawPdf.parse(bytes))?.objectBody(1)).toContain('/Marker true');
  });

  it('has no object that a later revision freed, and one put to use again', async () => {
    const add = (file: string, objects: string, table: string) => {
      const prev = /startxref\n(\d+)\n%%EOF\s*$/.exec(file)![1];
      const at = file.length + 1 + objects.length;
      const place = String(file.length + 1).padStart(10, '0');
      return `${file}\n${objects}xref\n${table.replace('AT', place)}trailer\n<< /Size 6 /Root 1 0 R /Prev ${prev} >>\nstartxref\n${at}\n%%EOF`;
    };
    const freed = add(toLatin1(singleContentPdf()), '', '5 1\n0000000000 00001 f \n');
    const again = add(freed, '5 1 obj\n<< /New true >>\nendobj\n', '5 1\nAT 00001 n \n');
    const [without, renewed] = await Promise.all(
      [freed, again].map((file) => RawPdf.parse(fromLatin1(file))),
    );
    expect(without!.hasObject(5)).toBe(false);
    expect([without!.hasObject(4), without!.highestObjectNumber]).toEqual([true, 5]);
    expect([renewed!.generationOf(5), renewed!.objectBody(5)!.trim()]).toEqual([
      1,
      '<< /New true >>',
    ]);
  });

  it("reads a hybrid file's hidden objects from the stream its table names", async () => {
    const offsets: number[] = [0];
    let file = '%PDF-1.7\n';
    const page = '<< /Type /Page /Parent 2 0 R >>';
    [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      // an older page, which the stream's entry replaces
      '<< /Type /Page /Parent 2 0 R /Old true >>',
      streamBody('/Type /ObjStm /N 1 /First 4', `3 0 ${page}`),
      streamBody('/Type /XRef /W [1 2 1] /Index [3 1] /Size 6', '\x02\x00\x04\x00'),
    ].forEach((body, i) => {
      offsets.push(file.length);
      file += `${i + 1} 0 obj\n${body}\nendobj\n`;
    });
    const rows = offsets.map((at, i) =>
      i % 3 ? `${String(at).padStart(10, '0')} 00000 n \n` : '0000000000 65535 f \n',
    );
    const at = file.length;
    file += `xref\n0 6\n${rows.join('')}trailer\n<< /Size 6 /Root 1 0 R /XRefStm ${offsets[5]} >>\nstartxref\n${at}\n%%EOF`;
    const pdf = await RawPdf.parse(fromLatin1(file));
    expect(pdf!.objectBody(3)!.trim()).toBe(page);
    expect(pdf!.pageNumbers()).toEqual([3]);
    expect(pdf!.usesXrefStream).toBe(false);
  });

  it('keeps the object that holds the length of a cross-reference stream', async () => {
    const objects = [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      { num: 2, body: '<< /Type /Pages /Kids [] /Count 0 >>' },
      { num: 3, body: '35' },
    ];
    const file = toLatin1(buildXrefStreamPdf(objects, 1)).replace(/\/Length \d+/, '/Length 3 0 R');
    const pdf = await RawPdf.parse(fromLatin1(file));
    expect(pdf!.objectBody(3)!.trim()).toBe('35');
  });

  it('finds every object of a file with an entry that leads nowhere', async () => {
    const wrong = toLatin1(singleContentPdf()).replace(
      /\d{10}(?= 00000 n \ntrailer)/,
      '0000000012',
    );
    const pdf = await RawPdf.parse(fromLatin1(wrong));
    expect(pdf!.objectBody(5)).toContain('/BaseFont /Helvetica');
  });

  it('does not mistake a longer object number for a shorter one', async () => {
    const pdf = await RawPdf.parse(
      buildClassicPdf(
        [
          { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
          { num: 2, body: '<< /Type /Pages /Kids [912 0 R] /Count 1 >>' },
          { num: 12, body: '<< /Decoy true >>' },
          { num: 912, body: '<< /Type /Page /Parent 2 0 R >>' },
        ],
        1,
      ),
    );
    expect(pdf?.objectBody(12)).toContain('/Decoy true');
    expect(pdf?.pageNumbers()).toEqual([912]);
  });

  it('indexes a file with a long run of digits in linear time, as a signature placeholder has', async () => {
    // a signature's /Contents is a hex string of tens of thousands of zeros; an object scan
    // that retries the number at every digit of such a run is quadratic and takes seconds
    const pdf = await RawPdf.parse(
      buildClassicPdf(
        [
          { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
          { num: 2, body: '<< /Type /Pages /Kids [] /Count 0 >>' },
          { num: 3, body: `<< /Contents <${'0'.repeat(60_000)}> >>` },
        ],
        1,
      ),
    );
    expect(pdf?.objectBody(3)).toContain('/Contents');
  }, 2000);
});

describe('RawPdf.valueSpan', () => {
  it('reads a value from the outermost dictionary only', async () => {
    const pdf = await RawPdf.parse(singleContentPdf());
    const body = '<< /Type /Page /Annots [<< /Contents 99 0 R >>] /Contents 7 0 R >>';
    expect(pdf?.dictRef(body, 'Contents')).toBe(7);
  });

  it('is not fooled by a key name appearing inside a string', async () => {
    const pdf = await RawPdf.parse(singleContentPdf());
    const body = '<< /Title (a /Contents 42 0 R decoy) /Contents 8 0 R >>';
    expect(pdf?.dictRef(body, 'Contents')).toBe(8);
  });

  it('treats an indirect reference as one value rather than an integer', async () => {
    const pdf = await RawPdf.parse(singleContentPdf());
    const body = '<< /Length 12 0 R >>';
    expect(pdf?.dictInt(body, 'Length')).toBeNull();
    expect(pdf?.dictRef(body, 'Length')).toBe(12);
  });

  it('reads names and arrays', async () => {
    const pdf = await RawPdf.parse(singleContentPdf());
    const body = '<< /Type /Page /Kids [1 0 R 2 0 R] >>';
    expect(pdf?.dictName(body, 'Type')).toBe('Page');
    expect(pdf?.valueSpan(body, 'Kids')?.text).toBe('[1 0 R 2 0 R]');
  });
});

describe('RawPdf streams and pages', () => {
  it("reads an uncompressed stream's payload", async () => {
    const pdf = await RawPdf.parse(singleContentPdf('q 1 0 0 1 0 0 cm Q'));
    const data = await pdf?.streamData(4);
    expect(toLatin1(data ?? new Uint8Array())).toBe('q 1 0 0 1 0 0 cm Q');
  });

  it('recovers when /Length is wrong by falling back to the endstream keyword', async () => {
    const bytes = buildClassicPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
        { num: 3, body: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>' },
        { num: 4, body: '<< /Length 9999 >>\nstream\nHELLO\nendstream' },
      ],
      1,
    );
    const pdf = await RawPdf.parse(bytes);
    expect(toLatin1((await pdf?.streamData(4)) ?? new Uint8Array())).toBe('HELLO');
  });

  it('prefers the ObjStm copy when the newest xref calls the object compressed', async () => {
    // A stale top-level body for the same number must not win.
    const inner = '<< /Type /Page /Parent 2 0 R /Contents 9 0 R >>';
    const first = `3 0 ${inner}`;
    const objStm =
      `<< /Type /ObjStm /N 1 /First ${'3 0 '.length} \n/Length ${first.length} >>` +
      `\nstream\n${first}\nendstream`;
    const bytes = buildXrefStreamPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
        { num: 3, body: '<< /Type /Page /Contents 4 0 R /Stale true >>' },
        { num: 8, body: objStm },
      ],
      1,
      new Map([[3, 8]]),
    );
    const pdf = await RawPdf.parse(bytes);
    expect(pdf?.objectBody(3)).toContain('/Contents 9 0 R');
    expect(pdf?.objectBody(3)).not.toContain('/Stale');
  });

  it('reads a direct /Filter name rather than treating it as unreadable', async () => {
    const pdf = await RawPdf.parse(singleContentPdf('BT ET'));
    expect(toLatin1((await pdf?.streamData(4)) ?? new Uint8Array())).toBe('BT ET');
  });

  it('walks the page tree in document order, through intermediate nodes', async () => {
    const pdf = await RawPdf.parse(
      buildClassicPdf(
        [
          { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
          { num: 2, body: '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 3 >>' },
          {
            num: 3,
            body: '<< /Type /Pages /Parent 2 0 R /Kids [4 0 R 5 0 R] >>',
          },
          { num: 4, body: '<< /Type /Page /Parent 3 0 R >>' },
          { num: 5, body: '<< /Type /Page /Parent 3 0 R >>' },
          { num: 6, body: '<< /Type /Page /Parent 2 0 R >>' },
        ],
        1,
      ),
    );
    expect(pdf?.pageNumbers()).toEqual([4, 5, 6]);
    expect(pdf?.pageNumberAt(1)).toBe(5);
    expect(pdf?.pageNumberAt(9)).toBeNull();
  });

  it('survives a cyclic page tree instead of hanging', async () => {
    const pdf = await RawPdf.parse(
      buildClassicPdf(
        [
          { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
          { num: 2, body: '<< /Type /Pages /Kids [3 0 R] >>' },
          {
            num: 3,
            body: '<< /Type /Pages /Parent 2 0 R /Kids [2 0 R 4 0 R] >>',
          },
          { num: 4, body: '<< /Type /Page /Parent 3 0 R >>' },
        ],
        1,
      ),
    );
    expect(pdf?.pageNumbers()).toEqual([4]);
  });

  it('inherits /Resources from an ancestor page-tree node', async () => {
    const pdf = await RawPdf.parse(
      buildClassicPdf(
        [
          { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
          {
            num: 2,
            body:
              '<< /Type /Pages /Kids [3 0 R] /Count 1 ' +
              '/Resources << /Shading << /Sh0 9 0 R >> >> >>',
          },
          { num: 3, body: '<< /Type /Page /Parent 2 0 R >>' },
          { num: 9, body: '<< /ShadingType 2 >>' },
        ],
        1,
      ),
    );
    const resources = pdf?.pageInherited(3, 'Resources');
    expect(resources).toContain('/Sh0');
  });

  it('concatenates a multi-part /Contents array in order', async () => {
    const pdf = await RawPdf.parse(splitContentPdf(['q 1 0 0', '1 0 0 cm', 'Q']));
    const page = pdf?.pageNumberAt(0) ?? 0;
    const content = toLatin1((await pdf?.pageContent(page)) ?? new Uint8Array());
    expect(content).toBe('q 1 0 0\n1 0 0 cm\nQ\n');
  });
});

describe('undoPngPredictor', () => {
  it('reverses an Up-filtered image back to its original rows', () => {
    const rowLen = 3;
    // Row 0 is filter 0 (None); row 1 is filter 2 (Up) with deltas.
    const encoded = new Uint8Array([0, 10, 20, 30, 2, 1, 2, 3]);
    const out = undoPngPredictor(encoded, 1, 8, rowLen);
    expect(Array.from(out)).toEqual([10, 20, 30, 11, 22, 33]);
  });

  it('reverses a Sub-filtered row using the left neighbour', () => {
    const encoded = new Uint8Array([1, 5, 5, 5]);
    expect(Array.from(undoPngPredictor(encoded, 1, 8, 3))).toEqual([5, 10, 15]);
  });
});

describe('RawPdf stream limits', () => {
  it('a FlateDecode stream that inflates past 64 MB reads as unreadable, never held whole', async () => {
    // about 300 KB of zlib data that inflates to 300 MB of spaces
    const { deflateSync } = await import('node:zlib');
    const packed = deflateSync(Buffer.alloc(300 * 1024 * 1024, 0x20), { level: 9 });
    const pdf = await RawPdf.parse(
      buildClassicPdf(
        [
          { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
          { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
          { num: 3, body: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>' },
          { num: 4, body: streamBody('/Filter /FlateDecode', toLatin1(new Uint8Array(packed))) },
        ],
        1,
      ),
    );
    const base = process.memoryUsage().rss;
    let peak = 0;
    const watch = setInterval(() => {
      peak = Math.max(peak, process.memoryUsage().rss - base);
    }, 2);
    expect(await pdf!.streamData(4)).toBeNull();
    clearInterval(watch);
    expect(peak).toBeLessThan(150 * 1024 * 1024);
  }, 60_000);
});
