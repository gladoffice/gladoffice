// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import './helpers/pdfium';
import { PdfDocument } from '@/engine/pdfium/document';
import { createBlankDocument } from '@/engine/pdfium/create';
import { createField, FIELD, allFields } from '@/engine/pdfium/forms';
import {
  compactRedactedPdf,
  get,
  readCanonicalPdf,
  set,
  type CanonicalPdf,
  type Value,
} from '@/engine/pdfdoc/compact';
import { AgentSnapshotWriter } from '@/engine/pdfdoc/agent-object-snapshots';
import {
  captureAgentGraphInverse,
  preflightAgentGraphInverse,
  reserveAgentGraphIdentities,
} from '@/engine/pdfdoc/agent-graph-inverses';
const ref = (num: number): Value => ({ kind: 'ref', num, gen: 0 });
async function fixture() {
  const doc = await PdfDocument.open(await createBlankDocument(2));
  createField(doc, 0, {
    type: FIELD.TEXTFIELD,
    name: 'Original',
    value: 'Ada',
    rect: { left: 10, bottom: 10, right: 100, top: 30 },
  });
  const before = doc.save();
  const pdf = readCanonicalPdf(before);
  const page = doc.m.EPDFPage_GetObjectNumber(doc.page(0));
  const annots = get(pdf.object(page).value, 'Annots');
  if (annots?.kind !== 'array' || annots.items[0]?.kind !== 'ref') throw Error('fixture');
  const widget = annots.items[0].num;
  const parent = get(pdf.object(widget).value, 'Parent');
  const field = parent?.kind === 'ref' ? parent.num : widget;
  const after = reserveAgentGraphIdentities(
    before,
    compactRedactedPdf(before, new Set([widget, field])),
  );
  doc.dispose();
  return { before, after, page, widget, field };
}
const save = (pdf: CanonicalPdf) => new AgentSnapshotWriter(pdf).save();
it('restores original widget identity and graph while preserving a later independent field', async () => {
  const f = await fixture();
  const inverse = captureAgentGraphInverse(f.before, f.after);
  const doc = await PdfDocument.open(f.after);
  createField(doc, 1, {
    type: FIELD.TEXTFIELD,
    name: 'Later',
    value: 'Grace',
    rect: { left: 20, bottom: 20, right: 110, top: 40 },
  });
  const current = doc.save();
  doc.dispose();
  const pdf = readCanonicalPdf(current);
  const unchanged = save(readCanonicalPdf(current));
  const restored = save(preflightAgentGraphInverse(pdf, inverse));
  expect(save(pdf)).toEqual(unchanged);
  const reopened = await PdfDocument.open(restored);
  expect(
    allFields(reopened)
      .map((f) => f.field.name)
      .sort(),
  ).toEqual(['Later', 'Original']);
  expect(get(readCanonicalPdf(restored).object(f.page).value, 'Annots')).toEqual({
    kind: 'array',
    items: [ref(f.widget)],
  });
  reopened.dispose();
});
it('rejects reused removed object numbers without modifying the current graph', async () => {
  const f = await fixture();
  const inverse = captureAgentGraphInverse(f.before, f.after);
  const pdf = readCanonicalPdf(f.after),
    original = pdf.object;
  const reused: CanonicalPdf = {
    ...pdf,
    numbers: [...pdf.numbers, f.widget],
    object: (n) =>
      n === f.widget
        ? {
            gen: 0,
            value: {
              kind: 'dict',
              pairs: [{ key: '/Manual', value: { kind: 'atom', raw: 'true' } }],
            },
          }
        : original(n),
  };
  const before = structuredClone(reused.object(f.widget));
  expect(() => preflightAgentGraphInverse(reused, inverse)).toThrow(/changed|reused|conflict/i);
  expect(reused.object(f.widget)).toEqual(before);
});
it('restores only changed dictionary properties and rejects overlapping changes', async () => {
  const doc = await PdfDocument.open(await createBlankDocument(1));
  const before = doc.save();
  doc.dispose();
  const beforePdf = readCanonicalPdf(before),
    root = get(beforePdf.trailer, 'Root');
  if (root?.kind !== 'ref') throw Error('root');
  const afterPdf = readCanonicalPdf(before);
  set(afterPdf.object(root.num).value, 'Lang', { kind: 'atom', raw: '(en)' });
  const after = save(afterPdf),
    inverse = captureAgentGraphInverse(before, after);
  const current = readCanonicalPdf(after);
  set(current.object(root.num).value, 'Manual', { kind: 'atom', raw: 'true' });
  const output = preflightAgentGraphInverse(current, inverse);
  expect(get(output.object(root.num).value, 'Lang')).toBeUndefined();
  expect(get(output.object(root.num).value, 'Manual')).toEqual({ kind: 'atom', raw: 'true' });
  set(current.object(root.num).value, 'Lang', { kind: 'atom', raw: '(fr)' });
  expect(() => preflightAgentGraphInverse(current, inverse)).toThrow(/changed|conflict/i);
});
it('reservation keeps no removed field data and survives native save and reopen', async () => {
  const f = await fixture(),
    pdf = readCanonicalPdf(f.after);
  expect(pdf.numbers).not.toContain(f.widget);
  expect(pdf.numbers).not.toContain(f.field);
  const doc = await PdfDocument.open(f.after);
  expect(allFields(doc)).toEqual([]);
  const saved = doc.save();
  doc.dispose();
  const again = await PdfDocument.open(saved);
  expect(allFields(again)).toEqual([]);
  again.dispose();
  const root = get(readCanonicalPdf(saved).trailer, 'Root');
  if (root?.kind !== 'ref') throw Error('root');
  const mark = get(readCanonicalPdf(saved).object(root.num).value, 'GladOfficeAgentGraphReservation');
  expect(mark?.kind).toBe('ref');
  expect(new TextDecoder().decode(saved)).not.toContain('Ada');
});
it('new incoming references to tool-created structural objects conflict', async () => {
  const f = await fixture();
  const inverse = captureAgentGraphInverse(f.after, f.before);
  const current = readCanonicalPdf(f.before);
  const root = get(current.trailer, 'Root');
  if (root?.kind !== 'ref') throw Error('root');
  set(current.object(root.num).value, 'ManualWidgetLink', ref(f.widget));
  expect(() => preflightAgentGraphInverse(current, inverse)).toThrow(/relationship/);
});
it('changed tool-created field values conflict rather than deleting later work', async () => {
  const f = await fixture(),
    inverse = captureAgentGraphInverse(f.after, f.before),
    current = readCanonicalPdf(f.before);
  set(current.object(f.field).value, 'V', { kind: 'atom', raw: '(Manual)' });
  expect(() => preflightAgentGraphInverse(current, inverse)).toThrow(/changed/);
});
it('duplicate current memberships conflict before input mutation', async () => {
  const f = await fixture(),
    inverse = captureAgentGraphInverse(f.before, f.after),
    current = readCanonicalPdf(f.after);
  set(current.object(f.page).value, 'Annots', {
    kind: 'array',
    items: [ref(f.widget), ref(f.widget)],
  });
  const before = structuredClone(current.object(f.page));
  expect(() => preflightAgentGraphInverse(current, inverse)).toThrow(/Duplicate/);
  expect(current.object(f.page)).toEqual(before);
});
it('cyclic removed graph dependencies restore with their original identities', async () => {
  const f = await fixture(),
    original = readCanonicalPdf(f.before);
  set(original.object(f.widget).value, 'GladOfficeTestCycle', ref(f.widget));
  const before = save(original),
    inverse = captureAgentGraphInverse(before, f.after);
  const restored = save(preflightAgentGraphInverse(readCanonicalPdf(f.after), inverse));
  expect(get(readCanonicalPdf(restored).object(f.widget).value, 'GladOfficeTestCycle')).toEqual(
    ref(f.widget),
  );
  const reopened = await PdfDocument.open(restored);
  expect(allFields(reopened)).toHaveLength(1);
  reopened.dispose();
});
it('restoring a removed field preserves edits to an existing unrelated sibling field', async () => {
  const doc = await PdfDocument.open(await createBlankDocument(1));
  for (const name of ['Removed', 'Sibling'])
    createField(doc, 0, {
      type: FIELD.TEXTFIELD,
      name,
      value: name,
      rect: { left: 10, bottom: 10, right: 100, top: 30 },
    });
  const before = doc.save(),
    page = doc.m.EPDFPage_GetObjectNumber(doc.page(0));
  doc.dispose();
  const pdf = readCanonicalPdf(before),
    annots = get(pdf.object(page).value, 'Annots');
  if (annots?.kind !== 'array' || annots.items.some((v) => v.kind !== 'ref')) throw Error('annots');
  const [removed, sibling] = annots.items as { kind: 'ref'; num: number; gen: number }[];
  const parent = get(pdf.object(removed.num).value, 'Parent');
  const after = reserveAgentGraphIdentities(
    before,
    compactRedactedPdf(
      before,
      new Set([removed.num, ...(parent?.kind === 'ref' ? [parent.num] : [])]),
    ),
  );
  const current = readCanonicalPdf(after),
    siblingParent = get(current.object(sibling.num).value, 'Parent');
  const target = siblingParent?.kind === 'ref' ? siblingParent.num : sibling.num;
  set(current.object(target).value, 'V', { kind: 'atom', raw: '(Manual sibling)' });
  const inverse = captureAgentGraphInverse(before, after);
  const restored = save(preflightAgentGraphInverse(current, inverse));
  expect(get(readCanonicalPdf(restored).object(target).value, 'V')).toEqual({
    kind: 'atom',
    raw: '(Manual sibling)',
  });
  const opened = await PdfDocument.open(restored);
  expect(allFields(opened)).toHaveLength(2);
  opened.dispose();
});
it('later resource sharing does not count as a new structural dependency', async () => {
  const f = await fixture(),
    inverse = captureAgentGraphInverse(f.after, f.before),
    current = readCanonicalPdf(f.before);
  const font = current.numbers.find((n) => {
    const type = get(current.object(n).value, 'Type');
    return type?.kind === 'atom' && type.raw === '/Font';
  });
  if (font === undefined) throw Error('font');
  const root = get(current.trailer, 'Root');
  if (root?.kind !== 'ref') throw Error('root');
  set(current.object(root.num).value, 'ManualSharedFont', ref(font));
  const result = preflightAgentGraphInverse(current, inverse);
  expect(get(result.object(root.num).value, 'ManualSharedFont')).toEqual(ref(font));
});
it('patch-only ignored objects still rehydrate missing annotation appearance dependencies', async () => {
  const f = await fixture(),
    before = readCanonicalPdf(f.before);
  const ignored = before.numbers.filter(
    (n) => !readCanonicalPdf(f.after).numbers.includes(n) && n !== f.widget && n !== f.field,
  );
  expect(ignored.length).toBeGreaterThan(0);
  const inverse = captureAgentGraphInverse(f.before, f.after, { ignoreObjects: ignored });
  const restored = save(preflightAgentGraphInverse(readCanonicalPdf(f.after), inverse));
  const opened = await PdfDocument.open(restored);
  expect(allFields(opened)[0].field.value).toBe('Ada');
  opened.dispose();
});
it('restoring a removed note preserves a later deletion of an unrelated surviving note', async () => {
  const { ANNOT, createAnnotation, readAnnotation } = await import('@/engine/pdfium/annots');
  const doc = await PdfDocument.open(await createBlankDocument());
  for (const contents of ['Tool removed', 'Manual removed', 'Surviving'])
    createAnnotation(doc, 0, {
      subtype: ANNOT.TEXT,
      rect: { left: 10, bottom: 10, right: 20, top: 20 },
      contents,
    });
  const before = doc.save(),
    page = doc.m.EPDFPage_GetObjectNumber(doc.page(0));
  doc.dispose();
  const annots = get(readCanonicalPdf(before).object(page).value, 'Annots');
  if (annots?.kind !== 'array' || annots.items[0].kind !== 'ref') throw Error('fixture');
  const after = reserveAgentGraphIdentities(
    before,
    compactRedactedPdf(before, new Set([annots.items[0].num])),
  );
  const inverse = captureAgentGraphInverse(before, after),
    manual = await PdfDocument.open(after);
  expect(manual.m.FPDFPage_RemoveAnnot(manual.page(0), 0)).toBe(true);
  const current = manual.save();
  manual.dispose();
  const restored = await PdfDocument.open(
    save(preflightAgentGraphInverse(readCanonicalPdf(current), inverse)),
  );
  expect(restored.m.FPDFPage_GetAnnotCount(restored.page(0))).toBe(2);
  expect([0, 1].map((i) => readAnnotation(restored, 0, i).contents)).toEqual([
    'Tool removed',
    'Surviving',
  ]);
  restored.dispose();
});
it('a fully restored original annotation group stays below later overlapping additions', async () => {
  const { ANNOT, createAnnotation, readAnnotation } = await import('@/engine/pdfium/annots');
  const doc = await PdfDocument.open(await createBlankDocument());
  createAnnotation(doc, 0, {
    subtype: ANNOT.TEXT,
    rect: { left: 10, bottom: 10, right: 20, top: 20 },
    contents: 'Original',
  });
  const before = doc.save(),
    page = doc.m.EPDFPage_GetObjectNumber(doc.page(0));
  doc.dispose();
  const annots = get(readCanonicalPdf(before).object(page).value, 'Annots');
  if (annots?.kind !== 'array' || annots.items[0].kind !== 'ref') throw Error('fixture');
  const after = reserveAgentGraphIdentities(
      before,
      compactRedactedPdf(before, new Set([annots.items[0].num])),
    ),
    inverse = captureAgentGraphInverse(before, after);
  const manual = await PdfDocument.open(after);
  createAnnotation(manual, 0, {
    subtype: ANNOT.TEXT,
    rect: { left: 10, bottom: 10, right: 20, top: 20 },
    contents: 'Later',
  });
  const current = manual.save();
  manual.dispose();
  const restored = await PdfDocument.open(
    save(preflightAgentGraphInverse(readCanonicalPdf(current), inverse)),
  );
  expect([0, 1].map((i) => readAnnotation(restored, 0, i).contents)).toEqual(['Original', 'Later']);
  restored.dispose();
});
it('reservation refuses an ambiguous existing technical catalog property', async () => {
  const doc = await PdfDocument.open(await createBlankDocument());
  const before = doc.save();
  doc.dispose();
  const pdf = readCanonicalPdf(before),
    root = get(pdf.trailer, 'Root');
  if (root?.kind !== 'ref') throw Error('root');
  set(pdf.object(root.num).value, 'GladOfficeAgentGraphReservation', {
    kind: 'atom',
    raw: '(Unrelated existing data)',
  });
  const after = save(pdf);
  expect(() => reserveAgentGraphIdentities(before, after)).toThrow(/Ambiguous/);
});
