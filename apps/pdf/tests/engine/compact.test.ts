// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { compactRedactedPdf, rewriteCanonicalPdf, set } from '@/engine/pdfdoc/compact';
import { toLatin1 } from '@/engine/text/pdfdoc/bytes';
import { buildClassicPdf, streamBody } from './text/pdfFixtures';
import { RawPdf } from '@/engine/text/pdfdoc/raw';

describe('redaction compaction', () => {
  it('prunes orphan streams and removed field references without parsing strings as references', async () => {
    const data = 'endstream\nendobj\n99 0 obj\n<< /Secret 7 0 R >>';
    const bytes = buildClassicPdf(
      [
        {
          num: 1,
          body: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [7 0 R] >> /Test (7 0 R \\(fake\\)) /Hex <3720302052> >>',
        },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
        { num: 3, body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R >>' },
        { num: 4, body: streamBody('', data) },
        { num: 7, body: '<< /FT /Tx /V (PRIVATE_FIELD) /AP 8 0 R >>' },
        { num: 8, body: streamBody('', 'PRIVATE_APPEARANCE') },
        { num: 9, body: streamBody('', 'PRIVATE_OLD_CONTENT') },
      ],
      1,
    );
    const saved = compactRedactedPdf(bytes, new Set([7]));
    const text = toLatin1(saved);
    expect(text).not.toContain('PRIVATE');
    expect(text).toContain(data);
    expect(text).toContain('/Test (7 0 R \\(fake\\))');
    const raw = (await RawPdf.parse(saved))!;
    expect(raw.pageNumbers()).toEqual([3]);
    expect(raw.objectBody(7)).toBeNull();
  });

  it('fails closed on a bad stream length and on an incremental input', () => {
    const malformed = buildClassicPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Payload 2 0 R >>' },
        { num: 2, body: '<< /Length 900 >>\nstream\nshort\nendstream' },
      ],
      1,
    );
    expect(() => compactRedactedPdf(malformed, new Set())).toThrow('Cannot safely rewrite');
    const incremental = toLatin1(
      buildClassicPdf([{ num: 1, body: '<< /Type /Catalog >>' }], 1),
    ).replace('/Root 1 0 R', '/Prev 17 /Root 1 0 R');
    expect(() =>
      compactRedactedPdf(
        Uint8Array.from(incremental, (c) => c.charCodeAt(0)),
        new Set(),
      ),
    ).toThrow('Cannot safely rewrite');
  });

  it('a rewrite writes the same picture or font program once, and nothing that differs', async () => {
    const picture = (dict: string, data = 'PIXELS') =>
      streamBody(`/Type /XObject /Subtype /Image /Width 2 /Height 3 ${dict}`, data);
    const page = (names: string) =>
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 9 9] /Resources << /XObject << ${names} >> >> >>`;
    const bytes = buildClassicPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Pages 2 0 R /Fonts [20 0 R 21 0 R 22 0 R 23 0 R] >>' },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>' },
        { num: 3, body: page('/A 10 0 R /B 12 0 R /C 14 0 R') },
        { num: 4, body: page('/A 11 0 R /B 13 0 R /C 15 0 R') },
        // alike with their masks, alike but for the pixels, alike but for the mask
        { num: 10, body: picture('/SMask 16 0 R') },
        { num: 11, body: picture('/SMask 17 0 R') },
        { num: 12, body: picture('') },
        { num: 13, body: picture('', 'OTHERS') },
        { num: 14, body: picture('/SMask 16 0 R') },
        { num: 15, body: picture('/SMask 13 0 R') },
        { num: 16, body: picture('', 'MASK') },
        { num: 17, body: picture('', 'MASK') },
        { num: 20, body: streamBody('/Length1 4', 'FONT') },
        { num: 21, body: streamBody('/Length1 4', 'FONT') },
        { num: 22, body: streamBody('', 'q Q') },
        { num: 23, body: streamBody('', 'q Q') },
      ],
      1,
    );
    const text = toLatin1(rewriteCanonicalPdf(bytes, {}));
    expect(text).toContain('/A 10 0 R /B 12 0 R /C 10 0 R');
    expect(text).toContain('/A 10 0 R /B 13 0 R /C 15 0 R');
    expect(text).toContain('/Fonts [20 0 R 20 0 R 22 0 R 23 0 R]');
    expect(text.match(/\nstream\n/g)).toHaveLength(8);

    // a picture that is taken out leaves the other its own
    const removed = toLatin1(rewriteCanonicalPdf(bytes, { removed: new Set([10]) }));
    expect(removed).toContain('/A 14 0 R /B 13 0 R');
    expect(removed).not.toContain('10 0 R');
  });

  it('a rewrite writes an added object only when something refers to it', async () => {
    const bytes = buildClassicPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
        { num: 3, body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>' },
      ],
      1,
    );
    const saved = rewriteCanonicalPdf(bytes, {
      mutate: (pdf) => {
        const used = pdf.add({ kind: 'atom', raw: '(USED)' });
        pdf.add({ kind: 'atom', raw: '(UNUSED)' });
        set(pdf.object(1).value, 'Extra', used);
      },
    });
    const text = toLatin1(saved);
    expect(text).toContain('/Extra 4 0 R');
    expect(text).toContain('4 0 obj\n(USED)');
    expect(text).not.toContain('UNUSED');
    expect((await RawPdf.parse(saved))!.pageNumbers()).toEqual([3]);
  });
});
