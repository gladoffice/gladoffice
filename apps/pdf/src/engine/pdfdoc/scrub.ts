// SPDX-License-Identifier: Apache-2.0
/**
 * What deleted content leaves outside the page content, dropped in every full save
 * (docs/spec/editors/pdf.md, A save keeps nothing that was deleted), and the copies that a
 * redaction or Remove metadata takes out (What redaction and Remove metadata take out).
 */
import { fromLatin1, toLatin1 } from '../text/pdfdoc/bytes';
import { decodeFormContent } from '../text/pdfdoc/formContent';
import {
  get,
  name,
  pageNumbers,
  resolveValue,
  resourcesOf,
  rewriteCanonicalPdf,
  set,
  type CanonicalPdf,
  type Value,
} from './compact';

export interface Scrub {
  /** object numbers of the pages a redaction touched */
  pages: Set<number>;
  /** and of those whose text or pictures were edited, with the marked contents they still draw */
  edited?: ReadonlyMap<number, ReadonlySet<number>>;
  /** whether pages were deleted */
  deleted?: boolean;
  /** the entries of the Info that changed, by their names in the XMP */
  info: Set<string>;
  /** the form's XFA data (a second copy of field values and page text) */
  xfa?: boolean;
  /** the XMP metadata streams of every object */
  xmp?: boolean;
}

/** The words of a structure element that repeat its text, and what stands for a picture. */
const REPEATS = ['ActualText', 'E', 'T'];
const ALTERNATE = 'Alt';

/** The streams any object names as its /Metadata; a page can also call a picture that. */
export function xmpStreams(pdf: CanonicalPdf): Set<number> {
  const found = new Set<number>();
  const visit = (value: Value): void => {
    const held = get(value, 'Metadata');
    const target = held?.kind === 'ref' && pdf.object(held.num);
    if (target && target.stream && !get(target.value, 'BBox') && !get(target.value, 'Width'))
      found.add(held.num);
    if (value.kind === 'array') value.items.forEach(visit);
    if (value.kind === 'dict') for (const pair of value.pairs) visit(pair.value);
  };
  for (const num of pdf.numbers) visit(pdf.object(num).value);
  return found;
}

/**
 * The forms and pictures that resources name and nothing draws: PDFium redacts a new copy of
 * one, and the original stays in the resources that other pages share.
 */
function undrawn(pdf: CanonicalPdf): number[] {
  /** The names in a drawing; null for what may draw anything, a font or what cannot be read. */
  const names = (num: number): string[] | null => {
    const { value, stream } = pdf.object(num);
    if (get(value, 'CharProcs')) return null;
    if (!stream || get(value, 'Width')) return [];
    try {
      return (
        decodeFormContent(pdf, pdf.object(num))
          .match(/\/[^\s()<>[\]{}/%]+/g)
          ?.map(name) ?? []
      );
    } catch {
      return null;
    }
  };
  const left = new Set<number>();
  const reached = new Set<number>();
  const todo: Value[] = [pdf.trailer];
  for (let value = todo.pop(); value; value = todo.pop()) {
    if (value.kind === 'array') for (const item of value.items) todo.push(item);
    // the structure tree refers to what an element was drawn as
    if (value.kind === 'dict')
      for (const pair of value.pairs)
        if (!/^(XObject|Stm|Obj)$/.test(name(pair.key))) todo.push(pair.value);
    if (value.kind !== 'ref' || reached.has(value.num)) continue;
    reached.add(value.num);
    const object = pdf.object(value.num).value;
    todo.push(object);
    const resources = resolveValue(pdf, resourcesOf(pdf, object));
    const table = resources && resolveValue(pdf, get(resources, 'XObject'));
    if (table?.kind !== 'dict') continue;
    const entries = new Map(table.pairs.map((pair) => [name(pair.key), pair.value]));
    const contents = get(object, 'Contents') ?? value;
    const parts = resolveValue(pdf, contents);
    const drawings = parts?.kind === 'array' ? [...parts.items] : [contents];
    for (const drawing of drawings)
      for (const each of (drawing.kind === 'ref' && names(drawing.num)) || entries.keys()) {
        const entry = entries.get(each);
        if (entry?.kind !== 'ref') continue;
        entries.delete(each);
        todo.push(entry);
        // a form without resources of its own draws from these
        if (!get(pdf.object(entry.num).value, 'Resources')) drawings.push(entry);
      }
    for (const entry of entries.values()) if (entry.kind === 'ref') left.add(entry.num);
  }
  return [...left].filter((num) => !reached.has(num));
}

/** The annotations the pages list. */
function listedAnnots(pdf: CanonicalPdf, tree: ReadonlySet<number>): Set<number> {
  const lists = [...tree].map((page) => resolveValue(pdf, get(pdf.object(page).value, 'Annots')));
  const items = lists.flatMap((list) => (list?.kind === 'array' ? list.items : []));
  return new Set(items.flatMap((annot) => (annot.kind === 'ref' ? [annot.num] : [])));
}

const subtype = (pdf: CanonicalPdf, num: number) => {
  const value = get(pdf.object(num).value, 'Subtype');
  return value?.kind === 'atom' ? value.raw : undefined;
};

/** Takes `names` out of the document's XMP; an XMP that cannot be read goes whole. */
function scrubXmp(pdf: CanonicalPdf, root: Value, names: string, removed: Set<number>): void {
  const held = get(root, 'Metadata');
  if (!names || held?.kind !== 'ref') return;
  const xmp = pdf.object(held.num);
  const text = xmp.stream && !get(xmp.value, 'Filter') ? toLatin1(xmp.stream) : '';
  if (!text.includes('<rdf:RDF')) removed.add(held.num);
  const entry = `<(${names})(\\s[^>]*)?(/>|>[^]*?</\\1>)|\\s(${names})=("[^"]*"|'[^']*')`;
  xmp.stream = fromLatin1(text.replace(new RegExp(entry, 'g'), ''));
  set(xmp.value, 'Length', { kind: 'atom', raw: String(xmp.stream.length) });
}

/**
 * A full save without what was deleted: PDFium still writes the objects it made or replaced in
 * the session, so the rewrite keeps only what the file refers to. `removed` are the objects that a
 * redaction or Remove metadata takes out as well; without it, a save this cannot read stays as
 * PDFium wrote it.
 */
export function withoutDeleted(
  bytes: Uint8Array,
  scrub: Scrub,
  readable: () => CanonicalPdf,
  removed: ReadonlySet<number> | null = null,
): Uint8Array {
  const out = new Set(removed);
  try {
    return rewriteCanonicalPdf(bytes, {
      removed: out,
      mutate: (pdf) => scrubCopies(pdf, scrub, out, readable),
    });
  } catch (error) {
    if (removed) throw error;
    return bytes;
  }
}

/** `removed` takes the objects the rewrite is to leave out, `readable` is `pdf` unprotected. */
function scrubCopies(
  pdf: CanonicalPdf,
  scrub: Scrub,
  removed: Set<number>,
  readable: () => CanonicalPdf,
): void {
  if (scrub.xmp) for (const num of xmpStreams(pdf)) removed.add(num);
  const tree = pageNumbers(pdf);
  const listed = listedAnnots(pdf, tree);
  // the window of a deleted note, which would keep it
  for (const num of listed) {
    const note = subtype(pdf, num) === '/Popup' && get(pdf.object(num).value, 'Parent');
    if (note && note.kind === 'ref' && !listed.has(note.num)) removed.add(num);
  }
  const root = resolveValue(pdf, get(pdf.trailer, 'Root'));
  if (root?.kind !== 'dict') return;
  scrubXmp(pdf, root, [...scrub.info].join('|'), removed);
  for (const num of [...scrub.pages, ...(scrub.edited?.keys() ?? [])])
    if (pdf.numbers.includes(num)) set(pdf.object(num).value, 'Thumb', undefined);
  if (scrub.xfa) {
    const form = resolveValue(pdf, get(root, 'AcroForm'));
    if (form?.kind === 'dict') set(form, 'XFA', undefined);
    set(root, 'NeedsRendering', undefined);
  }
  if (scrub.pages.size || scrub.edited?.size || scrub.deleted)
    for (const num of undrawn(get(pdf.trailer, 'Encrypt') ? readable() : pdf)) removed.add(num);
  /** What became of a page or one of its marked contents: 2 is gone, 1 may be changed. */
  const change = (page: Value | undefined, mcid?: Value): number => {
    if (page?.kind !== 'ref') return 0;
    if (!tree.has(page.num) || scrub.pages.has(page.num)) return 2;
    const marked = scrub.edited?.get(page.num);
    return marked ? (mcid?.kind === 'atom' && !marked.has(Number(mcid.raw)) ? 2 : 1) : 0;
  };
  const seen = new Set<Value>();
  // an element touches a page through its own or an inherited /Pg, or any kid's
  const visit = (value: Value | undefined, inherited?: Value): number => {
    const node = resolveValue(pdf, value);
    if (!node || seen.has(node)) return 0;
    seen.add(node);
    if (node.kind === 'array')
      return node.items.reduce((most, kid) => Math.max(most, visit(kid, inherited)), 0);
    if (node.kind !== 'dict') return change(inherited, node);
    const own = get(node, 'Pg');
    const page = own ?? inherited;
    const mcid = get(node, 'MCID');
    // the numbers of a form's own marked contents (/Stm) are not the page's
    if (mcid) return change(page, get(node, 'Stm') ? undefined : mcid);
    const object = get(node, 'Obj');
    // a deleted note or link; a field needs no page
    if (object?.kind === 'ref' && !listed.has(object.num))
      if (/^\/(?!Widget|Image|Form)/.test(subtype(pdf, object.num) ?? '')) {
        removed.add(object.num);
        return 2;
      }
    const kids = get(node, 'K');
    const most = Math.max(change(kids ? own : page), visit(kids, page));
    if (most) for (const key of REPEATS) set(node, key, undefined);
    if (most > 1) set(node, ALTERNATE, undefined);
    return most;
  };
  visit(get(root, 'StructTreeRoot'));
}
