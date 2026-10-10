// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import {
  createAnnotation,
  addReply,
  deleteAnnotation,
  readAnnotations,
  ensureAnnotationThreadNames,
} from '@/engine/pdfium/annots';
import { withUtf16 } from '@/engine/pdfium/memory';
import { makeFixture } from './helpers/fixtures';

function link(doc: PdfDocument, childIndex: number, parentIndex: number) {
  const page = doc.page(0);
  const child = doc.m.FPDFPage_GetAnnot(page, childIndex);
  const parent = doc.m.FPDFPage_GetAnnot(page, parentIndex);
  try {
    expect(doc.m.EPDFAnnot_SetLinkedAnnot(child, 'IRT', parent)).toBeTruthy();
  } finally {
    doc.m.FPDFPage_CloseAnnot(child);
    doc.m.FPDFPage_CloseAnnot(parent);
  }
}
function note(doc: PdfDocument, name: string) {
  return createAnnotation(doc, 0, {
    subtype: 1,
    name,
    contents: 'Imported note',
    rect: { left: 20, bottom: 600, right: 40, top: 620 },
  });
}

describe('PDF imported comment identity', () => {
  it('assigns missing names only within the linked thread and preserves them after save', async () => {
    const doc = await PdfDocument.open(await makeFixture('blank'));
    note(doc, '');
    note(doc, '');
    note(doc, '');
    note(doc, '');
    link(doc, 1, 0);
    link(doc, 2, 1);
    const name = ensureAnnotationThreadNames(doc, 0, 1);
    const saved = await PdfDocument.open(doc.save());
    try {
      const list = readAnnotations(saved, 0);
      expect(name).toBe(list[1]!.name);
      expect(name).not.toBe('');
      expect(new Set(list.slice(0, 3).map((item) => item.name)).size).toBe(3);
      expect(list[0]!.name).not.toBe('');
      expect(list[2]!.name).not.toBe('');
      expect(list[1]!.inReplyTo).toBe(list[0]!.name);
      expect(list[2]!.inReplyTo).toBe(list[1]!.name);
      expect(list[3]!.name).toBe('');
    } finally {
      saved.dispose();
      doc.dispose();
    }
  });
  it('names an imported parent when adding a reply, retaining the actual IRT reference', async () => {
    const doc = await PdfDocument.open(await makeFixture('blank'));
    note(doc, '');
    addReply(doc, 0, 0, 'Reply');
    const saved = await PdfDocument.open(doc.save());
    try {
      const list = readAnnotations(saved, 0);
      expect(list[0]!.name).not.toBe('');
      expect(list[1]!.inReplyTo).toBe(list[0]!.name);
    } finally {
      saved.dispose();
      doc.dispose();
    }
  });
  it('removes all nested descendants without matching unrelated duplicate names', async () => {
    const doc = await PdfDocument.open(await makeFixture('blank'));
    note(doc, 'duplicate');
    const reply = addReply(doc, 0, 0, 'Child');
    addReply(doc, 0, reply, 'Grandchild');
    note(doc, 'duplicate');
    const unrelated = addReply(doc, 0, 3, 'Unrelated reply');
    expect(unrelated).toBe(4);
    deleteAnnotation(doc, 0, 0);
    const saved = await PdfDocument.open(doc.save());
    try {
      const list = readAnnotations(saved, 0);
      expect(list.map((item) => item.contents)).toEqual(['Imported note', 'Unrelated reply']);
    } finally {
      saved.dispose();
      doc.dispose();
    }
  });
  it('terminates on cyclic imported IRT links and removes the connected descendants', async () => {
    const doc = await PdfDocument.open(await makeFixture('blank'));
    note(doc, 'root');
    const reply = addReply(doc, 0, 0, 'Child');
    const grandchild = addReply(doc, 0, reply, 'Grandchild');
    link(doc, 0, grandchild);
    note(doc, 'unrelated');
    // Missing names do not matter: deletion follows native references.
    const handle = doc.m.FPDFPage_GetAnnot(doc.page(0), reply);
    try {
      withUtf16(doc.m, '', (ptr) => doc.m.FPDFAnnot_SetStringValue(handle, 'NM', ptr));
    } finally {
      doc.m.FPDFPage_CloseAnnot(handle);
    }
    deleteAnnotation(doc, 0, 0);
    expect(readAnnotations(doc, 0).map((item) => item.name)).toEqual(['unrelated']);
    doc.dispose();
  });
});
