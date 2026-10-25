// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { readBookmarks, writeBookmarks } from '@/engine/pdfium/bookmarks';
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
      { title: 'Website', pageIndex: null, uri: 'https://gladoffice-pdf.com', children: [] },
    ]);
    const saved = doc.save();
    doc.dispose();
    const re = await PdfDocument.open(saved);
    const list = readBookmarks(re);
    expect(list.map((b) => b.title)).toEqual(['Chapter 1', 'Website']);
    expect(list[0]!.pageIndex).toBe(0);
    expect(list[0]!.children[0]).toMatchObject({ title: 'Section 1.1', pageIndex: 1 });
    expect(list[1]!.uri).toBe('https://gladoffice-pdf.com');
    writeBookmarks(re, []);
    expect(readBookmarks(re)).toEqual([]);
    re.dispose();
  });
});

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
