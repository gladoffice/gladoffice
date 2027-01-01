// SPDX-License-Identifier: Apache-2.0
/**
 * The texts of marks that PDFium cannot lay out (docs/spec/editors/pdf.md, Marks on many pages):
 * `EmbeddedText` writes each on a page of a small document, and that page becomes a form.
 */
import { PdfError } from '../errors';
import { EmbeddedText, prepareText } from '../fonts/embedded-text';
import { fromLatin1 } from '../text/pdfdoc/bytes';
import { RawPdf } from '../text/pdfdoc/raw';
import { appendRevision, streamObject, type RevisionObject } from '../text/pdfdoc/revision';
import { createBlankDocument } from './create';
import { PdfDocument } from './document';
import type { TextStyle } from './objects';

/** A form of `doc` for each of `texts`, its baseline at `style.size` above its lower edge. */
export async function scriptForms(
  doc: PdfDocument,
  texts: string[],
  { font, size, color }: TextStyle,
  opacity: number,
): Promise<Map<string, number>> {
  const face = { bold: font.endsWith('-Bold') };
  const written = texts.map((text) => text.normalize());
  await prepareText(written.join('\n'), face);
  const base = (await RawPdf.parse(await createBlankDocument(texts.length)))!;
  let next = base.highestObjectNumber + 1;
  // one for all texts, so that a save keeps each font program once
  const fonts = new EmbeddedText();
  const lines = written.map((text) => {
    const line = fonts.line(text, 0, text.length, face);
    return { width: line.width * size, show: line.show(String(size)) };
  });
  const objects: RevisionObject[] = [];
  const entries = await fonts.fonts(() => next++, objects);
  const rgb = [color.r, color.g, color.b].map((n) => (n / 255).toFixed(4)).join(' ');
  const alpha = (Math.max(0, Math.min(1, opacity)) * color.a) / 255;
  const drawing = next++;
  objects.push({ num: drawing, body: streamObject('<< >>', fromLatin1('/GS gs /Text Do')) });
  lines.forEach(({ width, show }, index) => {
    const page = base.pageNumberAt(index)!;
    const text = next++;
    // with room about the line: the edge of a form cuts what it draws
    const box = `[0 0 ${width + 2 * size} ${3 * size}]`;
    objects.push(
      {
        // a group, made transparent as a whole: joined letters overlap where they meet
        num: text,
        body: streamObject(
          `<< /Type /XObject /Subtype /Form /BBox ${box} /Group << /S /Transparency >> /Resources << /Font << ${entries}>> >> >>`,
          fromLatin1(`BT ${rgb} rg ${size} ${size} Td ${show} ET`),
        ),
      },
      {
        num: page,
        body: fromLatin1(
          `<< /Type /Page /Parent ${base.dictRef(base.objectBody(page)!, 'Parent')} 0 R /MediaBox ${box} /Contents ${drawing} 0 R /Resources << /XObject << /Text ${text} 0 R >> /ExtGState << /GS << /ca ${alpha} >> >> >> >>`,
        ),
      },
    );
  });
  const source = await PdfDocument.open(appendRevision(base, objects)!);
  const forms = new Map<string, number>();
  try {
    texts.forEach((text, index) => {
      const form = doc.m.FPDF_NewXObjectFromPage(doc.handle, source.handle, index);
      if (!form) throw new PdfError('INTERNAL', 'Cannot store the text of a mark');
      forms.set(text, form);
    });
    return forms;
  } catch (error) {
    for (const form of forms.values()) doc.m.FPDF_CloseXObject(form);
    throw error;
  } finally {
    source.dispose();
  }
}
