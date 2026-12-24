// SPDX-License-Identifier: Apache-2.0
// A redacted word is in no stream and no string of the saved file, or its place is named
// (docs/spec/editors/pdf.md, What redaction and Remove metadata take out).
import { inflateSync } from 'node:zlib';
import { zlibSync } from 'fflate';
import { afterEach, expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { buildClassicPdf, buildXrefStreamPdf, streamBody } from '../engine/text/pdfFixtures';
import { undoDocumentOp } from '@/app/document/runDocumentOp';
import { protectActions } from '@/app/protect/protectActions';
import { documentStore } from '@/app/stores/documentStore';
import { readCanonicalPdf, type Value } from '@/engine/pdfdoc/compact';
import { isText, readText } from '@/engine/pdfdoc/stringSecurity';
import { PdfDocument } from '@/engine/pdfium/document';
import { encryptDocument } from '@/engine/pdfium/security';
import { extractPageText } from '@/engine/pdfium/text';
import { fromLatin1, toLatin1 } from '@/engine/text/pdfdoc/bytes';

afterEach(() => documentStore.getState().close());

const LINE = { left: 10, right: 290, bottom: 140, top: 170 };
const text = (word: string, y = 150) => `BT /F1 12 Tf 20 ${y} Td (${word}) Tj ET`;
const flate = (data: string) => toLatin1(zlibSync(fromLatin1(data)));

/** What the drawings and the strings of `bytes` say, text split over several strings joined. */
async function everything(bytes: Uint8Array, password?: string): Promise<string> {
  let plain = bytes;
  if (password) {
    const doc = await PdfDocument.open(bytes, password);
    plain = doc.saveWithoutSecurity();
    doc.dispose();
  }
  const pdf = readCanonicalPdf(plain);
  const said: string[] = [];
  const strings = (value: Value): void => {
    if (value.kind === 'atom') said.push(isText(value) ? readText(value) : value.raw);
    if (value.kind === 'array') value.items.forEach(strings);
    if (value.kind === 'dict') value.pairs.forEach((pair) => strings(pair.value));
  };
  for (const num of pdf.numbers) {
    const { value, stream } = pdf.object(num);
    strings(value);
    if (!stream) continue;
    let data = Buffer.from(stream);
    try {
      data = inflateSync(data);
    } catch {
      // not compressed
    }
    const drawing = data.toString('latin1');
    const shown = drawing.match(/\((?:\\.|[^\\)])*\)|<[\da-f\s]*>/gi) ?? [];
    said.push(drawing, shown.map((raw) => readText({ kind: 'atom', raw })).join(''));
  }
  return said.join('\n');
}

let state = 20261225;
const random = (below: number) => {
  state = (Math.imul(state ^ (state >>> 15), state | 1) + 0x6d2b79f5) >>> 0;
  return ((state ^ (state >>> 14)) >>> 0) % below;
};
const pick = <T>(list: readonly T[]): T => list[random(list.length)]!;

/**
 * Page 1 draws "Smith Case", page 2 "Jones Ltd", each in the page itself or in forms, with one
 * table of resources for both as FPDI and others write; the word can stand in one more place.
 */
function file() {
  const objects: { num: number; body: string }[] = [];
  const stream = (num: number, dict: string, data: string) =>
    objects.push({
      num,
      body: random(2)
        ? streamBody(`${dict} /Filter /FlateDecode`, flate(data))
        : streamBody(dict, data),
    });
  const place = pick([
    '',
    '',
    '',
    '',
    'structure',
    'drawn',
    'stamp',
    'button',
    'pattern',
    'sibling',
    'bookmark',
  ]);
  // PDFium, redacting a form, takes out of a table with a number of its own what other pages
  // draw: so only where nothing is expected of page 2
  const numbered = !random(3) && /^(structure)?$/.test(place);
  const table = [10, 11, 12, 13, 15, 16, 17, 18].map((num) => `/T${num} ${num} 0 R`).join(' ');
  const forms = `/XObject ${numbered ? '25 0 R' : `<< ${table} >>`}`;
  const own = `/Resources << /Font << /F1 6 0 R >> ${forms} >>`;
  const form = (num: number, data: string, resources = pick([own, '/Resources 2 0 R', ''])) =>
    stream(num, `/Type /XObject /Subtype /Form /BBox [0 0 300 300] ${resources}`, data);
  /** The contents of a page that draws `word`, its forms from object `num` on. */
  const page = (num: number, word: string, least = 0) => {
    const depth = least + random(4 - least);
    for (let i = 0; i < depth; i++) form(num + i, i ? `q /T${num + i - 1} Do Q` : text(word));
    const data = depth ? `q 1 0 0 1 0 0 cm /T${num + depth - 1} Do Q` : text(word);
    stream(num + 4, '', `${data} ${text(`Page ${num}`, 50)}`);
    return depth;
  };
  const depth = page(10, 'Smith Case', /^(structure|drawn)$/.test(place) ? 1 : 0);
  page(15, 'Jones Ltd');
  form(30, text('Smith Case'), own);
  const inherited = random(2);
  const separate = random(2);
  const resources = `<< /Font << /F1 6 0 R >> ${forms} ${place === 'pattern' ? '/Pattern << /P1 30 0 R >>' : ''} >>`;
  const kid = (contents: string, more: string, dict = '2 0 R') =>
    `<< /Type /Page /Parent 1 0 R /Contents ${contents} ${inherited ? '' : `/Resources ${dict}`} ${more} >>`;
  const annots: Record<string, string> = {
    stamp: '/Annots [<< /Type /Annot /Subtype /Stamp /Rect [9 9 90 30] /AP << /N 30 0 R >> >>]',
    button: '/Annots [41 0 R]',
    sibling: '/Annots [41 0 R]',
  };
  const roots: Record<string, string> = {
    button: '/AcroForm << /Fields [40 0 R] >>',
    sibling: '/AcroForm << /Fields [40 0 R] >>',
    bookmark: '/Outlines << /First << /Title (Smith Case) >> >>',
    structure: `/StructTreeRoot << /K << /S /P /Pg 3 0 R /K << /Type /MCR /Stm 10 0 R /MCID 0 >> >> >>`,
  };
  const drawn = {
    pattern: '/Pattern cs /P1 scn 0 0 300 300 re f',
    drawn: `q /T${9 + depth} Do Q`,
  }[place];
  stream(20, '', drawn ?? '');
  objects.push(
    {
      num: 1,
      body: `<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 300 300] ${inherited ? '/Resources 2 0 R' : ''} >>`,
    },
    { num: 2, body: resources },
    { num: 3, body: kid('14 0 R', '') },
    {
      num: 4,
      body: kid('[19 0 R 20 0 R]', annots[place] ?? '', separate ? resources : '2 0 R'),
    },
    { num: 5, body: `<< /Type /Catalog /Pages 1 0 R ${roots[place] ?? ''} >>` },
    { num: 6, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
    { num: 25, body: `<< ${table} >>` },
    { num: 40, body: '<< /T (group) /Kids [41 0 R 42 0 R] >>' },
    {
      num: 41,
      body: `<< /Type /Annot /Subtype /Widget /Rect [9 9 90 30] /Parent 40 0 R /T (a) /FT /Btn /Ff 65536 ${place === 'button' ? '/AP << /N 30 0 R >>' : ''} >>`,
    },
    {
      num: 42,
      body: `<< /Type /Annot /Subtype /Widget /Rect [9 9 90 30] /Parent 40 0 R /T (b) /FT /Tx ${place === 'sibling' ? '/V (Smith Case)' : ''} >>`,
    },
  );
  const build = random(2) ? buildClassicPdf : buildXrefStreamPdf;
  const named = { sibling: 'properties', bookmark: 'bookmarks', structure: '', '': '' }[place];
  return { bytes: build(objects, 5), place, numbered, named: named ?? '2' };
}

it('a redacted word is gone from the saved file, or its place is named', async () => {
  const store = documentStore.getState;
  for (let round = 0; round < 60; round++) {
    const made = file();
    let { bytes } = made;
    const password = random(4) ? undefined : 'owner';
    if (password) {
      const doc = await PdfDocument.open(bytes);
      encryptDocument(doc, { userPassword: 'user', ownerPassword: password });
      bytes = doc.save();
      doc.dispose();
    }
    const images = !random(3);
    const undone = !random(3);
    const reopened = !!random(2);
    const why = `round ${round}: ${JSON.stringify({ place: made.place, numbered: made.numbered, password, images, undone, reopened })}`;
    await store().openBytes({ name: 'a.pdf', bytes }, password);
    for (const [index, word] of ['Smith Case', 'Jones Ltd'].entries())
      expect(extractPageText(store().doc!, index), `${why} ${toLatin1(made.bytes)}`).toContain(
        word,
      );
    if (undone) {
      expect(await protectActions.markArea(1, LINE), why).toBe(true);
      expect(await undoDocumentOp(), why).toBe(true);
    }
    const said = await protectActions.applyRedactions(images, {}, [{ index: 0, rect: LINE }]);
    // both pages name the pattern where they share their resources
    if (made.place === 'pattern') expect([['1'], ['2']], why).toContainEqual(said?.map(String));
    else expect(said?.map(String), why).toEqual(made.named ? [made.named] : []);
    let left = await everything(store().file!.bytes, password);
    if (made.named) expect(left, why).toContain('Smith');
    else expect(left, why).not.toContain('Smith');
    if (!made.numbered)
      expect(extractPageText(store().doc!, 1), why).toMatch(/Jones Ltd[^]*Page 15/);
    if (!images) expect(extractPageText(store().doc!, 0), why).toContain('Page 10');

    if (reopened) await store().openBytes({ name: 'a.pdf', bytes: store().file!.bytes }, password);
    const next = await protectActions.applyRedactions(images, {}, [{ index: 1, rect: LINE }]);
    // the word also drawn on page 2 goes with this one
    expect(next, why).toEqual([]);
    left = await everything(store().file!.bytes, password);
    expect(left, why).not.toContain('Jones');
    if (made.place === 'drawn') expect(left, why).not.toContain('Smith');
  }
}, 120_000);
