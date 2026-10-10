// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import './helpers/pdfium';
import { PdfDocument } from '@/engine/pdfium/document';
import { createBlankDocument } from '@/engine/pdfium/create';
import { withUtf16 } from '@/engine/pdfium/memory';
import { renderPage } from '@/engine/pdfium/render';
import { extractPageText } from '@/engine/pdfium/text';
import { readCanonicalPdf, get, set } from '@/engine/pdfdoc/compact';
import {
  AgentSnapshotWriter,
  nativeObjectFingerprint,
  snapshotNativePageObject,
} from '@/engine/pdfdoc/agent-object-snapshots';
import { encryptFixture } from './helpers/fixtures';

async function source(): Promise<PdfDocument> {
  const doc = await PdfDocument.open(await createBlankDocument(1, { width: 200, height: 100 }));
  const { m } = doc,
    page = doc.page(0);
  const shape = m.FPDFPageObj_CreateNewRect(20, 20, 50, 30);
  m.FPDFPageObj_SetFillColor(shape, 255, 0, 0, 120);
  m.FPDFPath_SetDrawMode(shape, 1, false);
  m.FPDFPage_InsertObject(page, shape);
  const font = m.FPDFText_LoadStandardFont(doc.handle, 'Helvetica');
  const text = m.FPDFPageObj_CreateTextObj(doc.handle, font, 18);
  withUtf16(m, 'Saved text', (p) => m.FPDFText_SetText(text, p));
  m.FPDFPageObj_Transform(text, 1, 0, 0, 1, 70, 50);
  m.FPDFPage_InsertObject(page, text);
  m.FPDFPage_GenerateContent(page);
  m.FPDFPage_SetRotation(page, 1);
  doc.releasePage(0);
  doc.invalidatePageInfo();
  return doc;
}

describe('native object snapshots', () => {
  it('reassembles exact native resource graphs with transparency and live page rotation', async () => {
    const doc = await source();
    const snapshots = await Promise.all(
      [0, 1].map((index) => snapshotNativePageObject(doc, 0, index)),
    );
    const writer = new AgentSnapshotWriter(readCanonicalPdf(doc.save()));
    const pageNumber = doc.m.EPDFPage_GetObjectNumber(doc.page(0));
    writer.replacePageObjects(pageNumber, snapshots);
    const restored = await PdfDocument.open(writer.save());
    try {
      expect(renderPage(restored, 0, { scale: 2 })).toEqual(renderPage(doc, 0, { scale: 2 }));
      expect(extractPageText(restored, 0)).toBe('Saved text');
      expect(restored.pageInfo(0).rotation).toBe(1);
      for (const [index, snapshot] of snapshots.entries())
        expect(nativeObjectFingerprint(await snapshotNativePageObject(restored, 0, index))).toBe(
          nativeObjectFingerprint(snapshot),
        );
    } finally {
      doc.dispose();
      restored.dispose();
    }
  });
  it('retains unrelated existing page resources when remapping object resources', async () => {
    const doc = await source();
    try {
      const snapshot = await snapshotNativePageObject(doc, 0, 0);
      const pdf = readCanonicalPdf(doc.save()),
        pageNumber = doc.m.EPDFPage_GetObjectNumber(doc.page(0));
      const page = pdf.object(pageNumber).value;
      const entry = get(page, 'Resources')!;
      const resources = entry.kind === 'ref' ? pdf.object(entry.num).value : entry;
      set(resources, 'UnrelatedResource', { kind: 'atom', raw: '(later manual metadata)' });
      const writer = new AgentSnapshotWriter(pdf);
      writer.replacePageObjects(pageNumber, [snapshot]);
      const saved = readCanonicalPdf(writer.save());
      expect(get(get(saved.object(pageNumber).value, 'Resources')!, 'UnrelatedResource')).toEqual({
        kind: 'atom',
        raw: '(later manual metadata)',
      });
    } finally {
      doc.dispose();
    }
  });
  it('rejects encrypted structural rewriting without removing protection', async () => {
    const encrypted = await encryptFixture(await createBlankDocument(), 'secret', 'owner');
    const doc = await PdfDocument.open(encrypted, 'owner');
    try {
      const bytes = doc.save();
      const exact = bytes.slice();
      expect(() => new AgentSnapshotWriter(readCanonicalPdf(bytes))).toThrow('Encrypted');
      expect(bytes).toEqual(exact);
      expect(get(readCanonicalPdf(doc.save()).trailer, 'Encrypt')).toBeDefined();
      await expect(PdfDocument.open(bytes)).rejects.toThrow();
    } finally {
      doc.dispose();
    }
  });
});

it('bounds cumulative cloning work before a transaction can adopt dense PDF objects', async () => {
  const { NativeObjectSnapshotBudget } = await import('@/engine/pdfdoc/agent-object-snapshots');
  const budget = new NativeObjectSnapshotBudget();
  for (let i = 0; i < 5; i++) budget.consume(32 * 1024 * 1024);
  expect(() => budget.consume(32 * 1024 * 1024)).toThrow('budget');
  const count = new NativeObjectSnapshotBudget();
  for (let i = 0; i < 1024; i++) count.consume(1);
  expect(() => count.consume(1)).toThrow('budget');
});

it('handles cyclic resource references and rejects excessive direct graph depth', async () => {
  const { agentValueFingerprint, captureAgentValue } =
    await import('@/engine/pdfdoc/agent-object-snapshots');
  const doc = await source();
  try {
    const pdf = readCanonicalPdf(doc.save());
    const root = get(pdf.trailer, 'Root')!;
    if (root.kind !== 'ref') throw new Error('fixture root');
    set(pdf.object(root.num).value, 'Self', root);
    expect(agentValueFingerprint(pdf, root)).toContain('ref');
    expect(captureAgentValue(pdf, root).objects.length).toBeGreaterThan(0);
    let nested: import('@/engine/pdfdoc/compact').Value = { kind: 'atom', raw: '0' };
    for (let i = 0; i < 102; i++) nested = { kind: 'array', items: [nested] };
    expect(() => captureAgentValue(pdf, nested)).toThrow('limits');
    expect(() => agentValueFingerprint(pdf, nested)).toThrow('limits');
  } finally {
    doc.dispose();
  }
});

it('reassembles a bounded native page with 32 independently styled objects', async () => {
  const { NativeObjectSnapshotBudget } = await import('@/engine/pdfdoc/agent-object-snapshots');
  const doc = await PdfDocument.open(await createBlankDocument(1, { width: 200, height: 100 }));
  try {
    const { m } = doc,
      page = doc.page(0);
    for (let i = 0; i < 32; i++) {
      const object = m.FPDFPageObj_CreateNewRect((i % 8) * 20, Math.floor(i / 8) * 20, 10, 10);
      m.FPDFPageObj_SetFillColor(object, i * 7, 200 - i * 3, 90, 100 + i);
      m.FPDFPath_SetDrawMode(object, 1, false);
      m.FPDFPage_InsertObject(page, object);
    }
    m.FPDFPage_GenerateContent(page);
    const snapshots = [],
      budget = new NativeObjectSnapshotBudget();
    for (let i = 0; i < 32; i++) snapshots.push(await snapshotNativePageObject(doc, 0, i, budget));
    const writer = new AgentSnapshotWriter(readCanonicalPdf(doc.save()));
    writer.replacePageObjects(m.EPDFPage_GetObjectNumber(page), snapshots);
    const restored = await PdfDocument.open(writer.save());
    try {
      expect(renderPage(restored, 0, { scale: 1 })).toEqual(renderPage(doc, 0, { scale: 1 }));
    } finally {
      restored.dispose();
    }
  } finally {
    doc.dispose();
  }
});

it('ignores technical cross-tool identity marks in fingerprints while preserving saved marks', async () => {
  const doc = await source();
  try {
    const original = nativeObjectFingerprint(await snapshotNativePageObject(doc, 0, 0));
    const object = doc.m.FPDFPage_GetObject(doc.page(0), 0);
    for (const prefix of [
      'GladOfficeAgentObject-v1-',
      'GladOfficeDecorationAnchor-v1-',
      'GladOfficeRedactionObject-v1-',
      'GladOfficeRedactionResult-v1-',
    ])
      doc.m.FPDFPageObj_AddMark(
        object,
        prefix +
          '01234567-89ab-cdef-0123-456789abcdef' +
          (prefix === 'GladOfficeRedactionObject-v1-' ? '-0' : ''),
      );
    doc.m.FPDFPage_GenerateContent(doc.page(0));
    const captured = await snapshotNativePageObject(doc, 0, 0);
    expect(nativeObjectFingerprint(captured)).toBe(original);
    expect(captured.content).toContain('GladOfficeDecorationAnchor-v1-');
    doc.m.FPDFPageObj_AddMark(
      object,
      'GladOfficeDecoration-v1-watermark-01234567-89ab-cdef-0123-456789abcdef',
    );
    doc.m.FPDFPage_GenerateContent(doc.page(0));
    expect(nativeObjectFingerprint(await snapshotNativePageObject(doc, 0, 0))).not.toBe(original);
  } finally {
    doc.dispose();
  }
});

it('retains near-prefix semantic marks and rejects duplicate technical identity families', async () => {
  const doc = await source();
  try {
    const original = nativeObjectFingerprint(await snapshotNativePageObject(doc, 0, 0));
    const object = doc.m.FPDFPage_GetObject(doc.page(0), 0);
    doc.m.FPDFPageObj_AddMark(
      object,
      'GladOfficeAgentObject-v1-01234567-89ab-cdef-0123-456789abcdef-suffix',
    );
    doc.m.FPDFPage_GenerateContent(doc.page(0));
    expect(nativeObjectFingerprint(await snapshotNativePageObject(doc, 0, 0))).not.toBe(original);
    doc.m.FPDFPageObj_AddMark(
      object,
      'GladOfficeDecorationAnchor-v1-01234567-89ab-cdef-0123-456789abcdef',
    );
    doc.m.FPDFPageObj_AddMark(
      object,
      'GladOfficeDecorationAnchor-v1-11234567-89ab-cdef-0123-456789abcdef',
    );
    doc.m.FPDFPage_GenerateContent(doc.page(0));
    await expect(snapshotNativePageObject(doc, 0, 0)).rejects.toThrow('Ambiguous');
  } finally {
    doc.dispose();
  }
});

it('preserves indirect resource categories and collision names across repeated restoration', async () => {
  const doc = await source();
  try {
    const pdf = readCanonicalPdf(doc.save()),
      number = doc.m.EPDFPage_GetObjectNumber(doc.page(0));
    const page = pdf.object(number).value,
      resourceEntry = get(page, 'Resources')!;
    const resources =
      resourceEntry.kind === 'ref' ? pdf.object(resourceEntry.num).value : resourceEntry;
    const snapshot = await snapshotNativePageObject(doc, 0, 0);
    const gs = get(resources, 'ExtGState')!;
    const dictionary = gs.kind === 'ref' ? pdf.object(gs.num).value : gs;
    const highest = Math.max(...pdf.numbers) + 1;
    const collision = `GladOfficeAgent${highest}Object0Resource0`;
    const existing = {
      kind: 'dict' as const,
      pairs: [{ key: '/ca', value: { kind: 'atom' as const, raw: '.123' } }],
    };
    set(dictionary, collision, existing);
    // Existing dictionaries may be indirect and must never be passed to set as refs.
    const spare = pdf.numbers.find((n) => get(pdf.object(n).value, 'Creator'))!;
    pdf.object(spare).value = dictionary;
    set(resources, 'ExtGState', { kind: 'ref', num: spare, gen: 0 });
    const writer = new AgentSnapshotWriter(pdf);
    writer.replacePageObjects(number, [snapshot]);
    const saved = readCanonicalPdf(writer.save());
    const finalResources = get(saved.object(number).value, 'Resources')!;
    expect(get(get(finalResources, 'ExtGState')!, collision)).toEqual(existing);
    expect(get(get(finalResources, 'ExtGState')!, collision + 'x')).toBeDefined();
  } finally {
    doc.dispose();
  }
});
