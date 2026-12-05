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
import { withUtf16 } from '@/engine/pdfium/memory';
import { addLink, readLinks, removeAnnotation } from '@/engine/pdfium/links';
import {
  addAttachment,
  deleteAttachment,
  listAttachments,
  readAttachment,
} from '@/engine/pdfium/attachments';
import { makeFixture } from './helpers/fixtures';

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
