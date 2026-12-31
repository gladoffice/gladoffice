// SPDX-License-Identifier: Apache-2.0
/**
 * Mends what the accessibility report names (docs/spec/document-accessibility.md, Part C): a
 * revision appended to the file, so a signature still covers what was signed.
 */
import { PdfError } from '../errors';
import type { PdfDocument } from '../pdfium/document';
import { isEncrypted } from '../pdfium/security';
import { countSignatures } from '../pdfium/signatures';
import { concatBytes, deflate, fromLatin1, toLatin1 } from '../text/pdfdoc/bytes';
import { parseOps } from '../text/pdfdoc/contentOps';
import { RawPdf } from '../text/pdfdoc/raw';
import { appendRevision, streamObject, type RevisionObject } from '../text/pdfdoc/revision';
import {
  get,
  parseValue,
  resolveValue,
  resourcesOf,
  set,
  valueText,
  type CanonicalPdf,
  type Ref,
  type Value,
} from './compact';
import { pageObject } from './page-labels';
import { at, itemsOf, lacksTabOrder, nameOf, readFigures, widgetsOf } from './structure';
import { textValue } from './stringSecurity';

export type TabOrder = 'structure' | 'rows';

export interface AccessibilityFix {
  /** `auto`: the structure where it holds every field of the page, else the rows */
  tabOrder?: 'auto' | TabOrder;
  /** Zero-based; without them, those with fields and no Tab order. */
  pages?: number[];
  /** By object number; without `alt`, a decoration that a screen reader passes over. */
  figures?: { id: number; alt?: string }[];
}

const cannot = (what: string): never => {
  throw new PdfError('UNSUPPORTED', what);
};

/** Why `fix` cannot be made in this PDF, or null. */
export function fixProblem(doc: PdfDocument, { tabOrder, figures = [] }: AccessibilityFix) {
  if (tabOrder === 'structure' && !doc.m.FPDFCatalog_IsTagged(doc.handle))
    return 'This PDF has no tags whose order the Tab key could follow: use rows';
  if (!figures.length) return null;
  if (isEncrypted(doc))
    return 'Figures cannot be described in a protected PDF: its password must be removed first';
  const known = new Map(readFigures(doc.readForCopy()).map((figure) => [figure.num, figure]));
  for (const { id, alt } of figures) {
    const figure = known.get(id);
    if (!figure) return `There is no figure ${id} in the structure of this PDF`;
    if (alt === undefined && !figure.plain)
      return `Figure ${id} has tagged parts of its own and cannot be made a decoration: describe it`;
  }
  return null;
}

/** The objects of a file to change and append again, each read once. */
export function valuesOf(raw: RawPdf): CanonicalPdf {
  const objects = new Map<number, { value: Value; gen: number }>();
  return {
    trailer: parseValue(`<</Root ${raw.rootNum} ${raw.generationOf(raw.rootNum)} R>>`),
    numbers: [],
    object(num) {
      let object = objects.get(num);
      if (!object) {
        const value = parseValue(raw.objectBody(num) ?? 'null');
        objects.set(num, (object = { value, gen: raw.generationOf(num) }));
      }
      return object;
    },
  };
}

/** The PDF with the fix, or null when it has nothing to mend. */
export async function fixAccessibility(
  doc: PdfDocument,
  { tabOrder, pages, figures = [] }: AccessibilityFix,
): Promise<Uint8Array | null> {
  const raw = await RawPdf.parse(doc.save({ incremental: countSignatures(doc) > 0 }));
  if (!raw) return cannot('Cannot parse the document structure');
  const pdf = valuesOf(raw);
  const changed = new Set<number>();
  const streams: RevisionObject[] = [];
  const pageOf = (num: number) => pdf.object(num).value;

  const isTagged = doc.m.FPDFCatalog_IsTagged(doc.handle);
  if (tabOrder)
    for (let index = 0; index < doc.pageCount; index++) {
      const num = pageObject(doc, index);
      const page = pageOf(num);
      if (pages ? !pages.includes(index) : !lacksTabOrder(pdf, page)) continue;
      if (page.kind !== 'dict') cannot('The pages of this protected PDF cannot be read');
      const inTree = () => widgetsOf(pdf, page).every((widget) => get(widget, 'StructParent'));
      const structure = tabOrder === 'auto' ? isTagged && inTree() : tabOrder === 'structure';
      set(page, 'Tabs', { kind: 'atom', raw: structure ? '/S' : '/R' });
      changed.add(num);
    }

  const known = new Map(
    figures.length ? readFigures(pdf).map((figure) => [figure.num, figure]) : [],
  );
  /** By page, the marked contents that become artifacts. */
  const artifacts = new Map<number, Set<number>>();
  for (const { id, alt } of figures) {
    const figure = known.get(id);
    if (!figure) return cannot(`There is no figure ${id}`);
    const element = pdf.object(id).value;
    if (alt !== undefined) {
      set(element, 'Alt', textValue(alt));
      changed.add(id);
      continue;
    }
    if (!figure.plain) cannot(`Figure ${id} has tagged parts of its own`);
    takeOut(pdf, get(element, 'P'), id, changed);
    for (const mark of figure.marks)
      artifacts.set(mark.page, (artifacts.get(mark.page) ?? new Set()).add(mark.id));
  }
  for (const [num, ids] of artifacts) {
    const page = pageOf(num);
    const content = await contentOf(raw, pdf, page);
    const packed = content && (await deflate(asArtifacts(pdf, page, content, ids)));
    if (!packed) return cannot('The content of the page cannot be read');
    const body = streamObject('<< /Filter /FlateDecode >>', packed);
    streams.push({ num: raw.highestObjectNumber + 1 + streams.length, body });
    set(page, 'Contents', { kind: 'ref', num: streams.at(-1)!.num, gen: 0 });
    changed.add(num);
    disown(pdf, get(page, 'StructParents'), ids, changed);
  }

  if (!changed.size) return null;
  const revision = [...changed].map((num) => ({
    num,
    body: fromLatin1(valueText(pdf.object(num).value)!),
  }));
  // a Tab order is a name, which a protected file has as it is
  const plain = !figures.length;
  return (
    appendRevision(raw, [...revision, ...streams], plain) ??
    cannot('The structure of this PDF cannot be added to')
  );
}

/** The page's content as one, or null when a part has a filter that is not read here. */
async function contentOf(raw: RawPdf, pdf: CanonicalPdf, page: Value) {
  const held = get(page, 'Contents');
  // `/Contents` may name an array that is an object of its own, which `raw.pageContent` does not read
  const list = resolveValue(pdf, held);
  const parts: Uint8Array[] = [];
  for (const part of list?.kind === 'array' ? list.items : itemsOf(held)) {
    const data = part.kind === 'ref' && (await raw.streamData(part.num));
    if (!data) return null;
    parts.push(data, fromLatin1('\n'));
  }
  return concatBytes(parts);
}

/** Takes element `id` from its parent's contents. */
function takeOut(pdf: CanonicalPdf, parent: Value | undefined, id: number, changed: Set<number>) {
  const isIt = (value: Value | undefined) => value?.kind === 'ref' && value.num === id;
  const holder = resolveValue(pdf, parent);
  const held = holder && get(holder, 'K');
  const kids = resolveValue(pdf, held);
  if (parent?.kind !== 'ref' || !holder || !kids) return cannot(`Figure ${id} has no parent`);
  if (isIt(held)) set(holder, 'K', undefined);
  else if (kids.kind === 'array') kids.items = kids.items.filter((kid) => !isIt(kid));
  changed.add(held?.kind === 'ref' && !isIt(held) ? held.num : parent.num);
}

/** The page's content with the marked contents `ids` as artifacts. */
function asArtifacts(pdf: CanonicalPdf, page: Value, content: Uint8Array, ids: Set<number>) {
  const source = toLatin1(content);
  const properties = at(pdf, resolveValue(pdf, resourcesOf(pdf, page)), 'Properties');
  let out = '';
  let from = 0;
  for (const { op, operands, start, end } of parseOps(source, true)) {
    if (op !== 'BDC') continue;
    const given = parseValue(operands.slice(1).join(' '));
    const own = given.kind === 'dict' ? given : at(pdf, properties, nameOf(given));
    const id = at(pdf, own, 'MCID');
    if (id?.kind !== 'atom' || !ids.has(Number(id.raw))) continue;
    out += `${source.slice(from, start)}/Artifact BMC`;
    from = end;
  }
  return fromLatin1(out + source.slice(from));
}

/** Says in the parent tree that no element holds the contents `ids` of the page with this `key`. */
function disown(
  pdf: CanonicalPdf,
  key: Value | undefined,
  ids: Set<number>,
  changed: Set<number>,
): void {
  const seen = new Set<Value>();
  // `owner`: the object a value that is none of its own is written in
  const visit = (value: Value | undefined, owner: number, found: boolean): void => {
    if (value?.kind === 'ref') owner = value.num;
    const node = resolveValue(pdf, value);
    if (!node || seen.has(node)) return;
    seen.add(node);
    if (found) {
      itemsOf(node).forEach((_, i, items) => {
        if (ids.has(i)) items[i] = { kind: 'atom', raw: 'null' };
      });
      changed.add(owner);
      return;
    }
    for (const kid of itemsOf(at(pdf, node, 'Kids'))) visit(kid, owner, false);
    const nums = get(node, 'Nums');
    const holder = nums?.kind === 'ref' ? nums.num : owner;
    const items = itemsOf(resolveValue(pdf, nums));
    for (let i = 0; i + 1 < items.length; i += 2) {
      const own = items[i]!;
      if (own.kind === 'atom' && key?.kind === 'atom' && own.raw === key.raw)
        visit(items[i + 1], holder, true);
    }
  };
  const root = get(pdf.trailer, 'Root') as Ref;
  const tree = get(pdf.object(root.num).value, 'StructTreeRoot')!;
  visit(
    get(resolveValue(pdf, tree)!, 'ParentTree'),
    (tree.kind === 'ref' ? tree : root).num,
    false,
  );
}
