// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import {
  MAX_OUTLINE_DEPTH,
  MAX_OUTLINE_NODES,
  readBookmarks,
  writeBookmarks,
  type Bookmark,
} from '@/engine/pdfium/bookmarks';
import { PdfError } from '@/engine/errors';
import { get, readCanonicalPdf, type Value } from '@/engine/pdfdoc/compact';
import { withUtf16 } from '@/engine/pdfium/memory';
import { addLink, readLinks, removeAnnotation } from '@/engine/pdfium/links';
import {
  addAttachment,
  deleteAttachment,
  listAttachments,
  readAttachment,
} from '@/engine/pdfium/attachments';
import { encryptFixture, makeFixture } from './helpers/fixtures';

describe('bookmarks', () => {
  it('writes a nested outline that survives a save', async () => {
    const doc = await PdfDocument.open(await makeFixture('two-pages'));
    expect(readBookmarks(doc)).toEqual([]);
    writeBookmarks(doc, [
      {
        title: 'Chapter 1',
        pageIndex: 0,
        children: [{ title: 'Section 1.1', pageIndex: 1, y: 300, children: [] }],
      },
      { title: 'Website', pageIndex: null, uri: 'https://example.com', children: [] },
    ]);
    const saved = doc.save();
    doc.dispose();
    const re = await PdfDocument.open(saved);
    const list = readBookmarks(re);
    expect(list.map((b) => b.title)).toEqual(['Chapter 1', 'Website']);
    expect(list[0]!.pageIndex).toBe(0);
    expect(list[0]!.children[0]).toMatchObject({ title: 'Section 1.1', pageIndex: 1 });
    expect(list[1]!.uri).toBe('https://example.com');
    writeBookmarks(re, []);
    expect(readBookmarks(re)).toEqual([]);
    re.dispose();
  });

  it('renaming one bookmark leaves the others byte for byte', async () => {
    const { before, after } = await rewritten((list) =>
      list.map((b) => (b.title === 'Zoom' ? { ...b, title: 'Renamed' } : b)),
    );
    const { Zoom, ...others } = before;
    expect(Object.keys(others)).toHaveLength(6);
    expect(after).toEqual({ ...others, Renamed: Zoom!.replace('Zoom', 'Renamed') });
  });

  it('renaming a bookmark to another PDF, or giving it a page here, changes that alone', async () => {
    const renamed = await rewritten((list) =>
      list.map((b) => (b.title === 'Other file' ? { ...b, title: 'Part 2' } : b)),
    );
    expect(renamed.after['Part 2']).toContain('part2.pdf');
    const { before, after } = await rewritten((list) =>
      list.map((b) =>
        b.title === 'Other file' ? { ...b, pageIndex: 1, y: 200, file: undefined } : b,
      ),
    );
    expect(after['Other file']).not.toContain('part2.pdf');
    expect({ ...after, 'Other file': '' }).toEqual({ ...before, 'Other file': '' });
  });

  it('adding, deleting and indenting a bookmark leave the others byte for byte', async () => {
    const added: Bookmark = { title: 'New', pageIndex: 1, y: 50, children: [] };
    const { before, after } = await rewritten((list) => [list[0]!, added, ...list.slice(1)]);
    expect(after).toEqual({ ...before, New: after.New });
    const deleted = await rewritten((list) => list.filter((b) => b.title !== 'Fit'));
    const { Fit: _gone, ...left } = before;
    expect(deleted.after).toEqual(left);
    const indented = await rewritten(([zoom, fit, ...rest]) => [
      { ...zoom!, children: [fit!] },
      ...rest,
    ]);
    expect(indented.after).toEqual({ ...before, Zoom: before.Zoom + '/Count 1 ' });
  });

  it('a moved bookmark keeps its target, colour, style and open state, and the counts follow', async () => {
    const { before, after, count } = await rewritten(([zoom, fit, named, other, red, closed]) => [
      { ...zoom!, children: [closed!, red!, other!, named!] },
      fit!,
    ]);
    // Zoom is open and shows its four; Closed hides its kid
    expect(after).toEqual({
      ...before,
      Zoom: before.Zoom + '/Count 4 ',
    });
    expect(count).toBe('6');
    const flat = await rewritten((list) =>
      list.flatMap(({ children, ...b }) => [{ ...b, children: [] }, ...children]),
    );
    expect(flat.after).toEqual({ ...before, Closed: before.Closed!.replace('/Count -1 ', '') });
    expect(flat.count).toBe('7');
  });

  it('bookmarks moved one after another, and in a protected PDF, keep their colour', async () => {
    let doc = await PdfDocument.open(
      await encryptFixture(foreignOutline(), 'secret', 'owner'),
      'secret',
    );
    const [zoom, fit, named, other, red, closed] = readBookmarks(doc);
    writeBookmarks(doc, [{ ...zoom!, children: [red!] }, fit!, named!, other!, closed!]);
    // in one document, then in the saved one
    const [parent, ...rest] = readBookmarks(doc);
    writeBookmarks(doc, [...parent!.children, { ...parent!, children: [] }, ...rest]);
    doc = await PdfDocument.open(doc.save(), 'secret');
    writeBookmarks(doc, [red!, zoom!, { ...fit!, children: [closed!] }, named!, other!]);
    const again = await PdfDocument.open(doc.save(), 'secret');
    expect(readBookmarks(again).map((b) => b.title)).toEqual([
      ...['Red', 'Zoom', 'Fit', 'Named', 'Other file'],
    ]);
    const { Red, Closed } = bookmarkObjects(again.saveWithoutSecurity());
    expect(Red).toContain('/Dest [3 0 R /FitH 450] /C [1 0 0] /F 2 ');
    expect(Closed).toContain('/Count -1 ');
    doc.dispose();
    again.dispose();
  });

  it('a bookmark that opens another file still does when it moves in the outline', async () => {
    const { before, after } = await rewritten(([zoom, fit, named, other, red, ...rest]) => [
      { ...zoom!, children: [other!] },
      ...[fit!, named!, red!, ...rest],
    ]);
    expect(after).toEqual({ ...before, Zoom: before.Zoom + '/Count 1 ' });

    const doc = await PdfDocument.open(
      foreignOutline((object) =>
        object.replace('/Dest[3 0 R/FitH 450]', '/A<</S/Launch/F(a b.docx)>>'),
      ),
    );
    const [zoom, fit, named, other, red] = readBookmarks(doc);
    expect([other!.file, red!.file]).toEqual([
      { path: 'part2.pdf', page: 0 },
      { path: 'a b.docx' },
    ]);
    const moved = [zoom!, fit!, { ...named!, children: [{ ...other!, children: [red!] }] }];
    writeBookmarks(doc, moved);
    const again = await PdfDocument.open(doc.save());
    expect(readBookmarks(again)).toEqual(moved);
    // a list without the file, as the assistant sends it, leaves the bookmark its own
    delete moved[2]!.children[0]!.file;
    writeBookmarks(again, moved);
    expect(readBookmarks(again)[2]!.children[0]!.file).toEqual({ path: 'part2.pdf', page: 0 });
    // and so when it moves
    const { file: _file, ...sent } = moved[2]!.children[0]!;
    writeBookmarks(again, [sent, moved[0]!]);
    expect(readBookmarks(again)[0]).toMatchObject({
      file: { path: 'part2.pdf', page: 0 },
      children: [{ title: 'Red', file: { path: 'a b.docx' } }],
    });
    doc.dispose();
    again.dispose();
  });

  it('a bookmark to a page of another PDF is no page of this one', async () => {
    const { list } = await rewritten((same) => same);
    expect(list.map((b) => [b.title, b.pageIndex])).toEqual([
      ['Zoom', 1],
      ['Fit', 1],
      ['Named', 1],
      ['Other file', null],
      ['Red', 0],
      ['Closed', 0],
    ]);
  });

  it('an outline past the read limits is read in part and never rewritten from that part', async () => {
    const doc = await PdfDocument.open(await makeFixture('two-pages'));
    // a file made elsewhere: one bookmark more than a read holds
    writeBookmarks(doc, flat(MAX_OUTLINE_NODES));
    appendRaw(doc, 0, 'extra');
    const read = readBookmarks(doc);
    expect(read).toHaveLength(MAX_OUTLINE_NODES);
    // renaming one would rewrite the outline without the bookmark the read left out
    read[0] = { ...read[0]!, title: 'Renamed' };
    expect(() => writeBookmarks(doc, read)).toThrow(PdfError);
    doc.dispose();

    const deep = await PdfDocument.open(await makeFixture('two-pages'));
    writeBookmarks(deep, [chain(MAX_OUTLINE_DEPTH)]);
    let leaf = deep.m.FPDFBookmark_GetFirstChild(deep.handle, 0);
    for (let child; (child = deep.m.FPDFBookmark_GetFirstChild(deep.handle, leaf));) leaf = child;
    appendRaw(deep, leaf, 'too deep');
    let depth = 0;
    for (let n = readBookmarks(deep)[0]; n; n = n.children[0]) depth++;
    expect(depth).toBe(MAX_OUTLINE_DEPTH);
    expect(() => writeBookmarks(deep, [])).toThrow(PdfError);
    deep.dispose();
  });

  it('an outline past the read limits is never written, and the old one stays', async () => {
    const doc = await PdfDocument.open(await makeFixture('two-pages'));
    writeBookmarks(doc, flat(MAX_OUTLINE_NODES));
    // Add on a full outline would make one the next read cannot see
    expect(() => writeBookmarks(doc, flat(MAX_OUTLINE_NODES + 1))).toThrow(PdfError);
    expect(() => writeBookmarks(doc, [chain(MAX_OUTLINE_DEPTH + 1)])).toThrow(PdfError);
    const read = readBookmarks(doc);
    expect(read).toHaveLength(MAX_OUTLINE_NODES);
    expect(read[0]!.title).toBe('B0');
    writeBookmarks(doc, read.slice(1));
    expect(readBookmarks(doc)).toHaveLength(MAX_OUTLINE_NODES - 1);
    doc.dispose();
  });
});

/** an outline as other programs write it, with more in it than a `Bookmark` holds */
function foreignOutline(edit = (object: string) => object): Uint8Array {
  const objects = [
    '<</Type/Catalog/Pages 2 0 R/Outlines 5 0 R/Names<</Dests<</Names[(chap)[4 0 R/XYZ 0 300 null]]>>>>>>',
    '<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 600]>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 600]>>',
    '<</Type/Outlines/First 6 0 R/Last 11 0 R/Count 6>>',
    '<</Title(Zoom)/Parent 5 0 R/Next 7 0 R/Dest[4 0 R/XYZ 50 500 2]>>',
    '<</Title(Fit)/Parent 5 0 R/Prev 6 0 R/Next 8 0 R/Dest[4 0 R/Fit]>>',
    '<</Title(Named)/Parent 5 0 R/Prev 7 0 R/Next 9 0 R/A<</S/GoTo/D(chap)>>>>',
    '<</Title(Other file)/Parent 5 0 R/Prev 8 0 R/Next 10 0 R/A<</S/GoToR/F(part2.pdf)/D[0/Fit]>>>>',
    '<</Title(Red)/Parent 5 0 R/Prev 9 0 R/Next 11 0 R/C[1 0 0]/F 2/Dest[3 0 R/FitH 450]>>',
    '<</Title(Closed)/Parent 5 0 R/Prev 10 0 R/First 12 0 R/Last 12 0 R/Count -1/Dest[3 0 R/Fit]>>',
    '<</Title(Kid)/Parent 11 0 R/Dest[4 0 R/XYZ 0 100 0]>>',
  ].map(edit);
  let pdf = '%PDF-1.7\n';
  const at = objects.map((object, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(offset).padStart(10, '0')} 00000 n \n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.join('')}`;
  pdf += `trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(pdf);
}
/** each bookmark's object, as the file has it, by title; without the links to its neighbours */
function bookmarkObjects(bytes: Uint8Array): Record<string, string> {
  const pdf = readCanonicalPdf(bytes);
  const text = (value: Value): string => {
    if (value.kind === 'ref') return `${value.num} 0 R`;
    if (value.kind === 'atom') return value.raw;
    if (value.kind === 'array') return `[${value.items.map(text).join(' ')}]`;
    return `<<${value.pairs.map((p) => `${p.key} ${text(p.value)} `).join('')}>>`;
  };
  const order = ['/Title', '/Dest', '/A', '/C', '/F', '/Count'];
  const out: Record<string, string> = {};
  const visit = (parent: Value): void => {
    for (let at = get(parent, 'First'); at?.kind === 'ref';) {
      const { value } = pdf.object(at.num);
      if (value.kind !== 'dict') return;
      const title = text(get(value, 'Title')!).slice(1, -1);
      out[title] = value.pairs
        .filter(({ key }) => !/^\/(?:Next|Prev|Parent|First|Last)$/.test(key))
        .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
        .map(({ key, value: held }) => {
          // PDFium may write a moved target as an object of its own
          return `${key} ${text(held.kind === 'ref' ? pdf.object(held.num).value : held)} `;
        })
        .join('');
      visit(value);
      at = get(value, 'Next');
    }
  };
  visit(outline(bytes));
  return out;
}
function outline(bytes: Uint8Array): Value {
  const pdf = readCanonicalPdf(bytes);
  const root = get(pdf.trailer, 'Root')!;
  const list = root.kind === 'ref' && get(pdf.object(root.num).value, 'Outlines');
  return list && list.kind === 'ref' ? pdf.object(list.num).value : root;
}
/** what the outline's objects are before and after `change` */
async function rewritten(change: (list: Bookmark[]) => Bookmark[]) {
  const doc = await PdfDocument.open(foreignOutline());
  const before = bookmarkObjects(doc.save());
  const list = readBookmarks(doc);
  const next = change(list);
  writeBookmarks(doc, next);
  const saved = doc.save();
  const again = await PdfDocument.open(saved);
  expect(readBookmarks(again)).toEqual(next);
  again.dispose();
  const after = bookmarkObjects(saved);
  const count = get(outline(saved), 'Count');
  doc.dispose();
  return { before, after, list, count: count?.kind === 'atom' && count.raw };
}

/** `count` top-level bookmarks */
const flat = (count: number): Bookmark[] =>
  Array.from({ length: count }, (_, i) => ({ title: `B${i}`, pageIndex: 0, children: [] }));

/** one bookmark nested `levels` deep */
function chain(levels: number): Bookmark {
  let node: Bookmark = { title: `L${levels - 1}`, pageIndex: 0, children: [] };
  for (let i = levels - 2; i >= 0; i--) node = { title: `L${i}`, pageIndex: 0, children: [node] };
  return node;
}

/** a bookmark appended under `parent` through PDFium itself, past the editor's checks */
function appendRaw(doc: PdfDocument, parent: number, title: string): void {
  expect(
    withUtf16(doc.m, title, (ptr) => doc.m.EPDFBookmark_AppendChild(doc.handle, parent, ptr)),
  ).toBeTruthy();
}

describe('links', () => {
  it('adds URI and GoTo links, lists and removes them', async () => {
    const doc = await PdfDocument.open(await makeFixture('two-pages'));
    const a = addLink(
      doc,
      0,
      { left: 10, bottom: 10, right: 110, top: 40 },
      { uri: 'https://example.org' },
    );
    const b = addLink(doc, 0, { left: 10, bottom: 100, right: 110, top: 140 }, { pageIndex: 1 });
    expect(a).toBe(0);
    expect(b).toBe(1);
    const saved = doc.save();
    doc.dispose();
    const re = await PdfDocument.open(saved);
    const links = readLinks(re, 0);
    expect(links).toHaveLength(2);
    expect(links[0]).toMatchObject({ uri: 'https://example.org' });
    expect(links[0]!.rect).toMatchObject({ left: 10, bottom: 10, right: 110, top: 40 });
    expect(links[1]!.pageIndex).toBe(1);
    removeAnnotation(re, 0, 0);
    expect(readLinks(re, 0)).toHaveLength(1);
    re.dispose();
  });
});

describe('attachments', () => {
  it('round-trips an embedded file', async () => {
    const doc = await PdfDocument.open(await makeFixture('blank'));
    const payload = new TextEncoder().encode('hello attachment');
    addAttachment(doc, 'notes.txt', payload, 'Some notes', 'text/plain');
    const saved = doc.save();
    doc.dispose();
    const re = await PdfDocument.open(saved);
    const list = listAttachments(re);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      index: 0,
      name: 'notes.txt',
      description: 'Some notes',
      size: payload.length,
    });
    expect(list[0]!.mimeType).toContain('text');
    expect(new TextDecoder().decode(readAttachment(re, 0))).toBe('hello attachment');
    expect(() => addAttachment(re, 'notes.txt', payload)).toThrow();
    deleteAttachment(re, 0);
    expect(listAttachments(re)).toEqual([]);
    re.dispose();
  });
});
