// SPDX-License-Identifier: Apache-2.0
import { PdfDocument } from '../pdfium/document';
import { getPageBoxes } from '../pdfium/pages';
import { readU32, readUtf16, readF64, withAlloc } from '../pdfium/memory';
import { applyRedactions, listRedactions, markTextRedaction } from '../pdfium/redact';
import { withTextPage } from '../pdfium/text';
import type { Rect } from '../pdfium/links';
import { generateContent } from '../pdfium/objects';
import { get, readCanonicalPdf, type CanonicalPdf, type Value } from './compact';
import {
  captureAgentGraphInverse,
  preflightAgentGraphInverse,
  reserveAgentGraphIdentities,
  type AgentGraphInverse,
} from './agent-graph-inverses';
import { supportsPageGeometryInverse } from './page-tools-geometry-inverse';
import {
  AgentSnapshotWriter,
  NativeObjectSnapshotBudget,
  snapshotNativePageObject,
  nativeObjectFingerprint,
  preserveNativeObjectIdentityMarks,
  geometryConflict,
  type NativeObjectSnapshot,
} from './agent-object-snapshots';

const ORIGINAL = 'GladOfficeRedactionObject-v1-';
const RESULT = 'GladOfficeRedactionResult-v1-';
const FOREIGN_IDENTITY =
  /^(?:GladOfficeAgentObject-v1-|GladOfficeDecorationAnchor-v1-)[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;
export interface RedactionTarget {
  pageIndex: number;
  quads: Rect[];
  text?: string;
}
export interface RedactionInverseSnapshot {
  version: 1;
  graph: AgentGraphInverse;
  pageObjectNumber: number;
  boxes: ReturnType<typeof getPageBoxes>;
  anchors: string[];
  order: string[];
  removed: {
    before: string | null;
    after: string | null;
    native: NativeObjectSnapshot;
    results: string[];
  }[];
  results: { id: string; expected: string; identities: string[] }[];
}
function marks(doc: PdfDocument, object: number): string[] {
  const { m } = doc;
  return Array.from({ length: m.FPDFPageObj_CountMarks(object) }, (_, index) => {
    const mark = m.FPDFPageObj_GetMark(object, index);
    return withAlloc(m, 4, (length) =>
      readUtf16(m, (buffer, size) =>
        m.FPDFPageObjMark_GetName(mark, buffer, size, length) ? readU32(m, length) : 0,
      ),
    );
  });
}
function removeTechnicalMarks(doc: PdfDocument, object: number, prefix: string): void {
  const names = marks(doc, object);
  for (let index = names.length - 1; index >= 0; index--)
    if (
      names[index]!.startsWith(prefix) &&
      !doc.m.FPDFPageObj_RemoveMark(object, doc.m.FPDFPageObj_GetMark(object, index))
    )
      geometryConflict();
}
function objects(doc: PdfDocument, index: number): number[] {
  const page = doc.page(index),
    count = doc.m.FPDFPage_CountObjects(page);
  if (count < 0 || count > 10000) geometryConflict();
  return Array.from({ length: count }, (_, i) => doc.m.FPDFPage_GetObject(page, i));
}
function numbers(doc: PdfDocument): number[] {
  const found = Array.from({ length: doc.pageCount }, (_, i) =>
    doc.m.EPDFPage_GetObjectNumber(doc.page(i)),
  );
  if (found.some((n) => n <= 0) || new Set(found).size !== found.length) geometryConflict();
  return found;
}
/** Only native page content serialization belongs to the content-family inverse.
 * Annotation appearances and shared resources remain graph dependencies. */
function contentObjects(pdf: CanonicalPdf, pageNumber: number): number[] {
  const seen = new Set<number>();
  const visit = (value: Value | undefined, depth = 0): void => {
    if (depth > 100 || seen.size > 10000) geometryConflict('Ambiguous page content graph');
    if (!value || (value.kind === 'atom' && value.raw === 'null')) return;
    if (value.kind === 'array') {
      value.items.forEach((item) => visit(item, depth + 1));
      return;
    }
    if (value.kind !== 'ref' || seen.has(value.num))
      geometryConflict('Ambiguous page content graph');
    seen.add(value.num);
    const object = pdf.object(value.num);
    if (!object.stream) visit(object.value, depth + 1);
  };
  visit(get(pdf.object(pageNumber).value, 'Contents'));
  return [...seen];
}
function checkPlain(doc: PdfDocument, pdf: CanonicalPdf): void {
  if (!supportsPageGeometryInverse(doc) || get(pdf.trailer, 'Encrypt'))
    geometryConflict('Signed or encrypted redaction inverses are not supported');
}

/** Cheap advertisement gate; structural/resource support is checked during staging. */
export function supportsRedactionInverse(doc: PdfDocument): boolean {
  return supportsPageGeometryInverse(doc);
}

interface VisibleCharacter {
  start: number;
  text: string;
  rect: Rect;
}
function visibleTextEvidence(
  doc: PdfDocument,
  pageIndex: number,
): { text: string; boundaries: Set<number>; characters: VisibleCharacter[] } {
  return withTextPage(doc, pageIndex, (tp) =>
    withAlloc(doc.m, 32, (ptr) => {
      const count = doc.m.FPDFText_CountChars(tp);
      if (count < 0 || count > 1_000_000)
        geometryConflict('Text evidence exceeds its bounded work');
      let text = '';
      const boundaries = new Set<number>([0]),
        characters: VisibleCharacter[] = [];
      for (let index = 0; index < count; index++) {
        const unicode = doc.m.FPDFText_GetUnicode(tp, index);
        if (!unicode || unicode > 0x10ffff) continue;
        const value = String.fromCodePoint(unicode),
          start = text.length;
        text += value;
        boundaries.add(text.length);
        if (!value.trim()) continue;
        if (!doc.m.FPDFText_GetCharBox(tp, index, ptr, ptr + 8, ptr + 16, ptr + 24))
          geometryConflict('Visible character evidence is unavailable');
        const rect = {
          left: readF64(doc.m, ptr),
          right: readF64(doc.m, ptr + 8),
          bottom: readF64(doc.m, ptr + 16),
          top: readF64(doc.m, ptr + 24),
        };
        if (!Object.values(rect).every(Number.isFinite))
          geometryConflict('Visible character geometry is invalid');
        characters.push({ start, text: value, rect });
      }
      return { text, boundaries, characters };
    }),
  );
}
function unselectedCharacters(
  doc: PdfDocument,
  pageIndex: number,
  selected: string,
): VisibleCharacter[] {
  const evidence = visibleTextEvidence(doc, pageIndex),
    start = evidence.text.indexOf(selected),
    end = start + selected.length;
  if (
    start < 0 ||
    start !== evidence.text.lastIndexOf(selected) ||
    !evidence.boundaries.has(start) ||
    !evidence.boundaries.has(end)
  )
    geometryConflict('The exact redaction text is missing or ambiguous');
  return evidence.characters.filter(
    (character) => character.start < start || character.start >= end,
  );
}
function verifyUnselectedCharacters(
  doc: PdfDocument,
  pageIndex: number,
  expected: VisibleCharacter[],
): void {
  const actual = visibleTextEvidence(doc, pageIndex).characters;
  if (
    actual.length !== expected.length ||
    actual.some((character, index) => {
      const original = expected[index]!;
      return (
        character.text !== original.text ||
        (Object.keys(original.rect) as (keyof Rect)[]).some(
          (key) => Math.abs(character.rect[key] - original.rect[key]) > 0.001,
        )
      );
    })
  )
    geometryConflict('The selected glyph cannot be redacted without changing unselected text');
}

/** Real redaction in an isolated PDF; no live store or provider is reachable. */
export async function prepareRedactionInverse(
  bytes: Uint8Array,
  target: RedactionTarget,
  password?: string,
  assertCurrent: () => void = () => {},
): Promise<{ bytes: Uint8Array; snapshot: RedactionInverseSnapshot }> {
  const doc = await PdfDocument.open(bytes, password);
  try {
    assertCurrent();
    const initial = doc.save(),
      pdf = readCanonicalPdf(initial);
    checkPlain(doc, pdf);
    if (
      !Number.isInteger(target.pageIndex) ||
      target.pageIndex < 0 ||
      target.pageIndex >= doc.pageCount ||
      (target.text !== undefined && (!target.text.trim() || target.text.length > 4096)) ||
      !target.quads.length ||
      target.quads.length > 10000 ||
      target.quads.some(
        (rect) =>
          ![rect.left, rect.right, rect.bottom, rect.top].every(Number.isFinite) ||
          rect.left >= rect.right ||
          rect.bottom >= rect.top,
      ) ||
      listRedactions(doc).length
    )
      geometryConflict('Ambiguous redaction scope or pending marks');
    const expectedText =
      target.text === undefined
        ? undefined
        : unselectedCharacters(doc, target.pageIndex, target.text);
    const pageNumbers = numbers(doc);
    const entries = objects(doc, target.pageIndex),
      scope = ORIGINAL + crypto.randomUUID() + '-';
    const budget = new NativeObjectSnapshotBudget();
    budget.assertCapacity(initial.length, entries.length * 2);
    const before: {
      id: string;
      oldResult?: string;
      native: NativeObjectSnapshot;
      fingerprint: string;
    }[] = [];
    const previousResults = new Set<string>();
    for (let index = 0; index < entries.length; index++) {
      const names = marks(doc, entries[index]!);
      for (const prefix of [ORIGINAL, RESULT]) {
        const family = names.filter((name) => name.startsWith(prefix));
        const pattern =
          prefix === RESULT
            ? /^GladOfficeRedactionResult-v1-[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/
            : /^GladOfficeRedactionObject-v1-[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}-(?:0|[1-9]\d{0,5})$/;
        if (family.length > 1 || family.some((name) => !pattern.test(name)))
          geometryConflict('Ambiguous prior redaction identity');
        if (prefix === RESULT && family[0]) {
          if (previousResults.has(family[0]))
            geometryConflict('Duplicated prior redaction identity');
          previousResults.add(family[0]);
        }
      }
      removeTechnicalMarks(doc, entries[index]!, ORIGINAL);
      if (!doc.m.FPDFPageObj_AddMark(entries[index]!, scope + index)) geometryConflict();
    }
    generateContent(doc, target.pageIndex);
    for (let index = 0; index < entries.length; index++) {
      const previousResults = marks(doc, entries[index]!).filter((name) => name.startsWith(RESULT));
      if (previousResults.length > 1) geometryConflict('Ambiguous prior redaction identity');
      const native = await snapshotNativePageObject(doc, target.pageIndex, index, budget);
      assertCurrent();
      before.push({
        id: scope + index,
        oldResult: previousResults[0],
        native,
        fingerprint: nativeObjectFingerprint(native),
      });
    }
    const graphBefore = doc.save();
    markTextRedaction(doc, target.pageIndex, target.quads);
    if (
      applyRedactions(doc, {
        rasterizePages: false,
        ...(target.text !== undefined ? { sensitiveTerms: [target.text] } : {}),
      }) !== 1
    )
      geometryConflict('Redaction did not affect exactly its target page');
    const afterEntries = objects(doc, target.pageIndex);
    const after: {
      family?: string;
      id: string;
      native: NativeObjectSnapshot;
      fingerprint: string;
    }[] = [];
    for (const object of afterEntries) {
      removeTechnicalMarks(doc, object, RESULT);
      if (!doc.m.FPDFPageObj_AddMark(object, RESULT + crypto.randomUUID())) geometryConflict();
    }
    generateContent(doc, target.pageIndex);
    for (let index = 0; index < afterEntries.length; index++) {
      const names = marks(doc, afterEntries[index]!),
        families = names.filter((name) => name.startsWith(scope));
      if (families.length > 1) geometryConflict('Ambiguous redaction object family');
      const id = names.filter((name) => name.startsWith(RESULT)).at(-1)!;
      const native = await snapshotNativePageObject(doc, target.pageIndex, index, budget);
      assertCurrent();
      after.push({ family: families[0], id, native, fingerprint: nativeObjectFingerprint(native) });
    }
    // Exact native family identity takes precedence over appearance-equivalent objects.
    const unchanged = new Map<string, string>();
    for (const entry of before) {
      const family = after.filter((result) => result.family === entry.id);
      if (family.length === 1) {
        // Identity survives a one-to-one content change. Later independent inverse
        // receipts may use this object as an order anchor without owning its text.
        if (entry.oldResult) {
          const object = afterEntries[after.indexOf(family[0]!)]!;
          removeTechnicalMarks(doc, object, RESULT);
          if (!doc.m.FPDFPageObj_AddMark(object, entry.oldResult)) geometryConflict();
          family[0]!.id = entry.oldResult;
        }
        if (family[0]!.fingerprint === entry.fingerprint) unchanged.set(entry.id, family[0]!.id);
      }
    }
    const snapshot: Omit<RedactionInverseSnapshot, 'graph'> = {
      version: 1,
      pageObjectNumber: pageNumbers[target.pageIndex]!,
      boxes: getPageBoxes(doc, target.pageIndex),
      order: after.map((entry) => entry.id),
      anchors: before.flatMap((entry) =>
        unchanged.has(entry.id) ? [unchanged.get(entry.id)!] : [],
      ),
      removed: before.flatMap((entry, index) =>
        unchanged.has(entry.id)
          ? []
          : [
              {
                before:
                  before.slice(0, index).findLast((item) => unchanged.has(item.id))?.id ?? null,
                after: before.slice(index + 1).find((item) => unchanged.has(item.id))?.id ?? null,
                native: entry.native,
                results: after
                  .filter((result) => result.family === entry.id)
                  .map((result) => result.id),
              },
            ],
      ),
      results: after
        .filter((entry) => ![...unchanged.values()].includes(entry.id))
        .map((entry) => ({
          id: entry.id,
          expected: entry.fingerprint,
          identities: marks(doc, afterEntries[after.indexOf(entry)]!).filter((name) =>
            FOREIGN_IDENTITY.test(name),
          ),
        })),
    };
    for (const entry of snapshot.removed) {
      entry.before = entry.before ? unchanged.get(entry.before)! : null;
      entry.after = entry.after ? unchanged.get(entry.after)! : null;
    }
    if (!snapshot.removed.length && !snapshot.results.length)
      geometryConflict('Redaction did not remove selected content');
    generateContent(doc, target.pageIndex);
    const output = reserveAgentGraphIdentities(graphBefore, doc.save());
    if (expectedText) {
      const reopened = await PdfDocument.open(output, password);
      try {
        assertCurrent();
        verifyUnselectedCharacters(reopened, target.pageIndex, expectedText);
      } finally {
        reopened.dispose();
      }
    }
    const beforePdf = readCanonicalPdf(graphBefore),
      afterPdf = readCanonicalPdf(output);
    const graph = captureAgentGraphInverse(graphBefore, output, {
      ignoreObjects: [
        ...new Set([
          ...contentObjects(beforePdf, snapshot.pageObjectNumber),
          ...contentObjects(afterPdf, snapshot.pageObjectNumber),
        ]),
      ],
      ignoreKeys: ['Contents', 'Resources'].map((key) => ({
        objectNumber: snapshot.pageObjectNumber,
        key,
      })),
    });
    if (
      JSON.stringify(snapshot).length + graph.before.length + graph.after.length >
      64 * 1024 * 1024
    )
      geometryConflict('Redaction inverse exceeds its receipt budget');
    return { bytes: output, snapshot: { ...snapshot, graph } };
  } finally {
    doc.dispose();
  }
}

export async function restoreRedactionInverse(
  bytes: Uint8Array,
  snapshot: RedactionInverseSnapshot,
  password?: string,
  assertCurrent: () => void = () => {},
): Promise<Uint8Array> {
  const doc = await PdfDocument.open(bytes, password);
  try {
    assertCurrent();
    const canonical = doc.save(),
      pdf = readCanonicalPdf(canonical);
    checkPlain(doc, pdf);
    const index = numbers(doc).indexOf(snapshot.pageObjectNumber);
    if (
      snapshot.version !== 1 ||
      index < 0 ||
      JSON.stringify(getPageBoxes(doc, index)) !== JSON.stringify(snapshot.boxes)
    )
      geometryConflict();
    const entries = objects(doc, index),
      wanted = new Set([...snapshot.anchors, ...snapshot.results.map((result) => result.id)]);
    const identities = new Map<string, number>();
    const order: string[] = [];
    for (let i = 0; i < entries.length; i++) {
      for (const id of marks(doc, entries[i]!).filter((name) => wanted.has(name))) {
        if (identities.has(id)) geometryConflict('A redacted object identity is ambiguous');
        identities.set(id, i);
        order.push(id);
      }
    }
    if (
      JSON.stringify(order) !== JSON.stringify(snapshot.order) ||
      [...wanted].some((id) => !identities.has(id))
    )
      geometryConflict('A redacted object or order changed');
    const budget = new NativeObjectSnapshotBudget();
    budget.assertCapacity(canonical.length, entries.length);
    const current: { ids: string[]; native: NativeObjectSnapshot }[] = [];
    for (let i = 0; i < entries.length; i++) {
      const native = await snapshotNativePageObject(doc, index, i, budget);
      assertCurrent();
      current.push({ ids: marks(doc, entries[i]!), native });
    }
    const continuations = new Set(snapshot.removed.flatMap((entry) => entry.results));
    for (const result of snapshot.results) {
      const entry = current[identities.get(result.id)!]!;
      if (nativeObjectFingerprint(entry.native) !== result.expected)
        geometryConflict('Redacted content was changed after the operation');
      if (
        !continuations.has(result.id) &&
        JSON.stringify(entry.ids.filter((name) => FOREIGN_IDENTITY.test(name)).sort()) !==
          JSON.stringify([...result.identities].sort())
      )
        geometryConflict('A generated redaction object gained a later identity dependency');
    }
    const removedIds = new Set(snapshot.results.map((result) => result.id));
    const ordered = current.filter((entry) => !entry.ids.some((id) => removedIds.has(id)));
    let previous: (typeof ordered)[number] | undefined,
      previousSlot: (typeof snapshot.removed)[number] | undefined;
    for (const entry of snapshot.removed) {
      let at = 0;
      if (previous && previousSlot?.before === entry.before && previousSlot.after === entry.after)
        at = ordered.indexOf(previous) + 1;
      else if (entry.after) at = ordered.findIndex((item) => item.ids.includes(entry.after!));
      else if (entry.before) {
        const anchor = ordered.findIndex((item) => item.ids.includes(entry.before!));
        if (anchor < 0) geometryConflict();
        at = anchor + 1;
      }
      if (at < 0) geometryConflict();
      // A unique surviving result identity remains an anchor for later independent
      // receipts. Other tools' identities also survive only an unambiguous mapping.
      const identityNames = [
        ...new Set(
          entry.results.flatMap((id) =>
            current[identities.get(id)!]!.ids.filter(
              (name) => FOREIGN_IDENTITY.test(name) || (entry.results.length === 1 && name === id),
            ),
          ),
        ),
      ];
      const native = preserveNativeObjectIdentityMarks(entry.native, {
        content:
          identityNames.map((name) => `/${name} BMC\n`).join('') +
          'EMC\n'.repeat(identityNames.length),
        resources: [],
      });
      previous = { ids: [], native };
      previousSlot = entry;
      ordered.splice(at, 0, previous);
    }
    const graph = preflightAgentGraphInverse(pdf, snapshot.graph);
    assertCurrent();
    const writer = new AgentSnapshotWriter(graph);
    writer.replacePageObjects(
      snapshot.pageObjectNumber,
      ordered.map((entry) => entry.native),
    );
    return writer.save();
  } finally {
    doc.dispose();
  }
}
