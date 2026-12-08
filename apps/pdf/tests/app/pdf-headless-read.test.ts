// SPDX-License-Identifier: Apache-2.0
// `pdf read --with` and `--find` (docs/spec/pdf-agent.md, Command line and MCP): the in-app
// list tools' items, without the editor.
import { describe, expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { textPdf } from './helpers/agent-ops';
import { PdfDocument } from '@/engine/pdfium/document';
import { ANNOT, addReply, createAnnotation } from '@/engine/pdfium/annots';
import { addAttachment } from '@/engine/pdfium/attachments';
import { writeBookmarks } from '@/engine/pdfium/bookmarks';
import { addLink } from '@/engine/pdfium/links';
import { PDF_READ_SECTIONS, readPdfSections } from '@/headless/read-sections';

const rect = { left: 40, bottom: 300, right: 120, top: 340 };

async function richPdf(): Promise<Uint8Array> {
  const doc = await PdfDocument.open(await textPdf());
  const note = createAnnotation(doc, 0, {
    subtype: ANNOT.TEXT,
    rect,
    contents: 'Check the total',
    author: 'Ada',
  });
  addReply(doc, 0, note, 'Done', 'Grace');
  addLink(doc, 1, rect, { uri: 'https://example.com/' });
  addLink(doc, 0, { ...rect, bottom: 400, top: 420 }, { pageIndex: 1 });
  addAttachment(doc, 'data.csv', new TextEncoder().encode('a,b\n1,2\n'), '', 'text/csv');
  writeBookmarks(doc, [
    { title: 'Start', pageIndex: 0, children: [{ title: 'Detail', pageIndex: 1, children: [] }] },
  ]);
  const bytes = doc.save();
  doc.dispose();
  return bytes;
}

describe('pdf read sections', () => {
  it('pdf read lists notes with their replies, links, bookmarks, attachments, sizes and security', async () => {
    const read = await readPdfSections(await richPdf(), {
      pages: [1, 2],
      sections: PDF_READ_SECTIONS,
    });
    const notes = read.notes as {
      page: number;
      name: string;
      contents: string;
      author: string;
      inReplyTo?: string;
    }[];
    const parent = notes.find((n) => n.contents === 'Check the total')!;
    expect(parent).toMatchObject({ page: 1, author: 'Ada' });
    expect(notes.find((n) => n.contents === 'Done')).toMatchObject({
      author: 'Grace',
      inReplyTo: parent.name,
    });
    expect(read.links).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ page: 1, target: 2 }),
        expect.objectContaining({ page: 2, uri: 'https://example.com/' }),
      ]),
    );
    expect(read.bookmarks).toEqual([
      // the page tops the outline writer set
      { title: 'Start', level: 1, page: 1, y: 842 },
      { title: 'Detail', level: 2, page: 2, y: 595 },
    ]);
    expect(read.attachments).toEqual([
      { name: 'data.csv', description: '', mimeType: 'text/csv', size: 8 },
    ]);
    expect(read.sizes).toEqual([
      expect.objectContaining({ page: 1, rotation: 0 }),
      expect.objectContaining({ page: 2, rotation: 0 }),
    ]);
    expect(read.decorations).toEqual([]);
    expect(read.security).toMatchObject({
      encrypted: false,
      permissions: { print: true, modify: true, copy: true },
      signatures: [],
    });
  });

  it('pdf read finds text on the pages read', async () => {
    const read = await readPdfSections(await textPdf(), { pages: [2], sections: [], find: 'page' });
    expect(read).toEqual({
      matches: [expect.objectContaining({ page: 2, start: 0, count: 4 })],
    });
  });
});
