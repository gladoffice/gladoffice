// SPDX-License-Identifier: Apache-2.0
/**
 * What deleted content leaves outside the page content, dropped in every full save
 * (docs/spec/editors/pdf.md, A save keeps nothing that was deleted), and the copies that a
 * redaction or Remove metadata takes out (What redaction and Remove metadata take out).
 */
import { fromLatin1, holds, toLatin1 } from '../text/pdfdoc/bytes';
import { decodeFormContent } from '../text/pdfdoc/formContent';
import {
  get,
  KEPT_SPACE,
  name,
  pageNumbers,
  resolveValue,
  resourcesOf,
  rewriteCanonicalPdf,
  set,
  unpackXmp,
  type CanonicalPdf,
  type EditablePdf,
  type Ref,
  type Value,
} from './compact';
import { placeActualText } from './actual-text';
import { numberTree } from './structure';

export interface Scrub {
  /** object numbers of the pages a redaction touched */
  pages: Set<number>;
  /** and of those whose text or pictures were edited, with the marked contents they still draw */
  edited?: ReadonlyMap<number, Set<number>>;
  /** whether pages were deleted */
  deleted?: boolean;
  /** whether marks were cut out of contents (page-marks.ts), for what only they drew with */
  undrawn?: boolean;
  scales?: Map<number, number>;
  /** the entries of the Info that changed, by their names in the XMP */
  info: Set<string>;
  /** the form's XFA data (a second copy of field values and page text) */
  xfa?: boolean;
  /** the XMP metadata streams of every object */
  xmp?: boolean;
}

/** This says nothing about the file; what is nested too deep is a file that cannot be read. */
const outOfMemory = (error: unknown) =>
  error instanceof RangeError && !/call stack/i.test(error.message);

/** The words of a structure element that repeat its text, and what stands for a picture. */
const REPEATS = ['ActualText', 'E', 'T'];
const ALTERNATE = 'Alt';

/** The object a reference leads to, over any references between. */
function endOf(pdf: CanonicalPdf, { num }: Ref): number {
  const seen = new Set<number>();
  while (!seen.has(num)) {
    seen.add(num);
    const { value } = pdf.object(num);
    if (value.kind === 'ref') num = value.num;
  }
  return num;
}

/** The streams any object names as its /Metadata; a page can also call a picture that. */
export function xmpStreams(pdf: CanonicalPdf): Set<number> {
  const found = new Set<number>();
  const visit = (value: Value): void => {
    const held = get(value, 'Metadata');
    if (held?.kind === 'ref') {
      const num = endOf(pdf, held);
      const target = pdf.object(num);
      if (target.stream && !get(target.value, 'BBox') && !get(target.value, 'Width'))
        found.add(num);
    }
    if (value.kind === 'array') value.items.forEach(visit);
    if (value.kind === 'dict') for (const pair of value.pairs) visit(pair.value);
  };
  for (const num of pdf.numbers) visit(pdf.object(num).value);
  return found;
}

/** The tables of resources that hold what a drawing names. */
const TABLES = /^(XObject|Font|Pattern|ExtGState|Shading|Properties)$/;

type Dict = Extract<Value, { kind: 'dict' }>;
type Pair = Dict['pairs'][number];

/** What a value holds, but for the keys of `not`: a structure tree's refer to what was drawn. */
function heldBy(value: Value, not = /^(Stm|Obj)$/): Value[] {
  if (value.kind === 'array') return value.items;
  if (value.kind !== 'dict') return value.kind === 'ref' ? [value] : [];
  return value.pairs.filter((pair) => !not.test(name(pair.key))).map((pair) => pair.value);
}

/**
 * Takes out of every table of resources what nothing draws, and adds the objects that only it
 * held to `removed`: what was taken off one page stays named in a table that other pages share.
 * `readable` is `pdf` unprotected.
 */
function dropUndrawn(pdf: CanonicalPdf, readable: CanonicalPdf, removed: Set<number>): void {
  /** The names in a drawing; null for one that cannot be read, which may draw anything. */
  const names = (num: number): Set<string> | null => {
    const { value, stream } = pdf.object(num);
    if (!stream || get(value, 'Width')) return new Set();
    try {
      const drawing = decodeFormContent(readable, readable.object(num));
      // PDF's own white space: \s also holds A0, a byte of many letters in UTF-8
      return new Set(drawing.match(/\/[^\0\t\n\f\r ()<>[\]{}/%]+/g)?.map(name));
    } catch (error) {
      if (outOfMemory(error)) throw error;
      return null;
    }
  };
  /** The drawings of a page, or of what is itself one or a font of them. */
  const drawingsOf = (value: Value): Value[] => {
    const object = resolveValue(pdf, value)!;
    const contents = get(object, 'Contents') ?? get(object, 'CharProcs') ?? value;
    const parts = resolveValue(pdf, contents);
    const own = parts?.kind === 'array' || get(object, 'CharProcs') ? heldBy(parts!) : [contents];
    // a note's look without resources of its own, which draws from its page's
    const under = (held?: Value) => (held ? heldBy(resolveValue(pdf, held)!) : []);
    const looks = under(get(object, 'Annots'))
      .flatMap((note) => under(get(resolveValue(pdf, note)!, 'AP')))
      .flatMap((look) => [look, ...under(look)]);
    const bare = (look: Value) =>
      look.kind === 'ref' && !get(pdf.object(look.num).value, 'Resources');
    return [...own, ...looks.filter(bare)];
  };
  const drawn = new Map<Dict, Set<Pair>>();
  const reached = new Set<number>();
  const todo: Value[] = [pdf.trailer];
  for (let value = todo.pop(); value; value = todo.pop()) {
    if (value.kind !== 'ref') {
      for (const held of heldBy(value)) todo.push(held);
      continue;
    }
    if (reached.has(value.num)) continue;
    reached.add(value.num);
    const object = pdf.object(value.num).value;
    for (const held of heldBy(object, /^(Stm|Obj|Resources)$/)) todo.push(held);
    const resources = resolveValue(pdf, resourcesOf(pdf, object));
    const entries = new Map<Pair, Set<Pair>>();
    for (const pair of resources?.kind === 'dict' ? resources.pairs : []) {
      const table = resolveValue(pdf, pair.value);
      if (!TABLES.test(name(pair.key)) || table?.kind !== 'dict') {
        todo.push(pair.value);
        continue;
      }
      const used = drawn.get(table) ?? new Set();
      drawn.set(table, used);
      for (const entry of table.pairs) entries.set(entry, used);
    }
    const drawings = [...drawingsOf(value)];
    for (const drawing of drawings) {
      const said = drawing.kind === 'ref' ? names(drawing.num) : null;
      for (const [entry, used] of entries) {
        if (said && !said.has(name(entry.key))) continue;
        entries.delete(entry);
        used.add(entry);
        todo.push(entry.value);
        // a form, pattern or font without resources of its own draws from these
        if (entry.value.kind === 'ref' && !get(pdf.object(entry.value.num).value, 'Resources'))
          drawings.push(...drawingsOf(entry.value));
      }
    }
  }
  for (const [table, used] of drawn) {
    for (const { value } of table.pairs)
      if (value.kind === 'ref' && !reached.has(value.num)) removed.add(value.num);
    table.pairs = table.pairs.filter((pair) => used.has(pair));
  }
}

// Destinations may be indirect and shared by links, actions and named destinations.
// Visit each object once without following references.
function scaleDestinations(pdf: CanonicalPdf, scales: Map<number, number>): void {
  const visit = (value: Value): void => {
    if (value.kind === 'dict') for (const pair of value.pairs) visit(pair.value);
    if (value.kind !== 'array') return;
    const [page, mode] = value.items;
    const scale = page?.kind === 'ref' && scales.get(page.num);
    if (!scale || mode?.kind !== 'atom') return value.items.forEach(visit);
    const count =
      mode.raw === '/FitR' ? 4 : mode.raw === '/XYZ' ? 2 : /^\/FitB?[HV]$/.test(mode.raw) ? 1 : 0;
    for (let i = 2; i < 2 + count; i++) {
      const n = resolveValue(pdf, value.items[i]);
      if (n?.kind === 'atom' && Number.isFinite(Number(n.raw)))
        value.items[i] = { kind: 'atom', raw: String(+(Number(n.raw) * scale).toFixed(6)) };
    }
  };
  for (const num of pdf.numbers) visit(pdf.object(num).value);
}

/** The annotations the pages list. */
export function listedAnnots(pdf: CanonicalPdf, tree: ReadonlySet<number>): Set<number> {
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
  const num = endOf(pdf, held);
  const xmp = pdf.object(num);
  unpackXmp(xmp);
  const text = xmp.stream && !get(xmp.value, 'Filter') ? toLatin1(xmp.stream) : '';
  if (!text.includes('<rdf:RDF')) removed.add(num);
  const entry = `<(${names})(\\s[^>]*)?(/>|>[^]*?</\\1>)|\\s(${names})=("[^"]*"|'[^']*')`;
  xmp.stream = fromLatin1(text.replace(new RegExp(entry, 'g'), ''));
  set(xmp.value, 'Length', { kind: 'atom', raw: String(xmp.stream.length) });
}

/**
 * What PDFium wrote, with the colour spaces that `liftResources` made alternates of a profile put
 * back. A file that this cannot read stays as PDFium wrote it.
 */
export function withSpaces(bytes: Uint8Array): Uint8Array {
  if (!holds(bytes, new RegExp(`/${KEPT_SPACE}`))) return bytes;
  const removed = new Set<number>();
  const mutate = (pdf: CanonicalPdf): void => {
    const kept = (held: Value): Value => {
      const value = resolveValue(pdf, held);
      const profile = value?.kind === 'array' ? resolveValue(pdf, value.items[1]) : undefined;
      if (profile && get(profile, KEPT_SPACE)) return get(profile, 'Alternate')!;
      if (held.kind === 'array') held.items = held.items.map(kept);
      if (held.kind === 'dict') for (const pair of held.pairs) pair.value = kept(pair.value);
      return held;
    };
    for (const num of pdf.numbers) {
      const object = pdf.object(num);
      if (get(object.value, KEPT_SPACE)) removed.add(num);
      object.value = resolveValue(pdf, kept(object.value)) ?? object.value;
    }
  };
  try {
    return rewriteCanonicalPdf(bytes, { removed, whole: true, mutate });
  } catch (error) {
    if (outOfMemory(error)) throw error;
    return bytes;
  }
}

/**
 * A full save without what was deleted: PDFium still writes the objects it made or replaced in
 * the session, so the rewrite keeps only what the file refers to. `removed` are the objects that a
 * redaction or Remove metadata takes out as well; without it, a save this cannot read stays as
 * PDFium wrote it. `tag` comes first, in the same rewrite, as each takes seconds on a large file;
 * when it fails, the save goes on without what it does.
 */
export function withoutDeleted(
  bytes: Uint8Array,
  scrub: Scrub,
  readable: () => CanonicalPdf,
  removed: ReadonlySet<number> | null = null,
  packed = false,
  tag?: (pdf: EditablePdf) => void,
): Uint8Array {
  const out = new Set(removed);
  try {
    return rewriteCanonicalPdf(bytes, {
      removed: out,
      packed,
      mutate: (pdf) => {
        tag?.(pdf);
        scrubCopies(pdf, scrub, out, readable);
      },
    });
  } catch (error) {
    if (tag) return withoutDeleted(bytes, scrub, readable, removed, packed);
    if (removed || outOfMemory(error)) throw error;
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
  if (scrub.xmp) {
    const info = resolveValue(pdf, get(pdf.trailer, 'Info'));
    if (info?.kind === 'dict')
      info.pairs = info.pairs.filter(({ key }) => name(key) === 'Producer');
    for (const num of xmpStreams(pdf)) removed.add(num);
  }
  const tree = pageNumbers(pdf);
  const listed = listedAnnots(pdf, tree);
  if (scrub.scales) scaleDestinations(pdf, scrub.scales);
  // the name that links.ts gives a place beside the action that opens it: where a file has the old
  // /Dests too, as Chrome writes them, Poppler looks for a name there only and finds none
  for (const num of listed) {
    const link = pdf.object(num).value;
    const dest = get(link, 'Dest');
    if (dest?.kind === 'atom' && /^\(page-link-\d+\)$/.test(dest.raw) && get(link, 'A'))
      set(link, 'Dest', undefined);
  }
  // PDFium leaves the source's number in the /Parent of a copied note's window
  for (const num of listed) {
    const { value, gen } = pdf.object(num);
    const own = get(value, 'Popup');
    if (own?.kind === 'ref' && listed.has(own.num))
      set(pdf.object(own.num).value, 'Parent', { kind: 'ref', num, gen });
  }
  // the window of a deleted note, which would keep it
  for (const num of listed) {
    const note = subtype(pdf, num) === '/Popup' && get(pdf.object(num).value, 'Parent');
    if (note && note.kind === 'ref' && !listed.has(note.num)) removed.add(num);
  }
  const root = resolveValue(pdf, get(pdf.trailer, 'Root'));
  if (root?.kind !== 'dict') return;
  scrubXmp(pdf, root, [...scrub.info].join('|'), removed);
  // a small picture of the page, and a program's private copy of it
  for (const num of new Set([...scrub.pages, ...(scrub.edited?.keys() ?? [])])) {
    for (const key of ['Thumb', 'PieceInfo'])
      if (pdf.numbers.includes(num)) set(pdf.object(num).value, key, undefined);
    placeActualText(pdf, num);
  }
  if (scrub.xfa) {
    const form = resolveValue(pdf, get(root, 'AcroForm'));
    if (form?.kind === 'dict') set(form, 'XFA', undefined);
    set(root, 'NeedsRendering', undefined);
  }
  if (scrub.pages.size || scrub.edited?.size || scrub.deleted || scrub.undrawn)
    dropUndrawn(pdf, get(pdf.trailer, 'Encrypt') ? readable() : pdf, removed);
  // Only a deleted page (3) loses its tags. A redaction (2) loses their text.
  const gone = (page?: Value) => scrub.deleted && page?.kind === 'ref' && !tree.has(page.num);
  const taggedObjects = new Set<number>();
  const change = (page: Value | undefined, mcid?: Value): number => {
    if (page?.kind !== 'ref') return 0;
    if (gone(page)) return 3;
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
    if (node.kind === 'array') {
      if (!scrub.deleted)
        return node.items.reduce((most, kid) => Math.max(most, visit(kid, inherited)), 0);
      let most = 0;
      node.items = node.items.filter((kid) => {
        const state = visit(kid, inherited);
        most = Math.max(most, state);
        return state !== 3;
      });
      return node.items.length ? Math.min(most, 2) : most;
    }
    if (node.kind !== 'dict') return change(inherited, node);
    const own = get(node, 'Pg');
    const page = own ?? inherited;
    const target = get(node, 'Stm') ?? get(node, 'Obj');
    if (scrub.deleted && target?.kind === 'ref' && !gone(page)) taggedObjects.add(target.num);
    const mcid = get(node, 'MCID');
    // the numbers of a form's own marked contents (/Stm) are not the page's
    if (mcid) return change(page, get(node, 'Stm') ? undefined : mcid);
    const object = get(node, 'Obj');
    // a deleted note or link; a field needs no page
    if (object?.kind === 'ref' && !listed.has(object.num))
      if (/^\/(?!Widget|Image|Form)/.test(subtype(pdf, object.num) ?? '')) {
        removed.add(object.num);
        return gone(page) ? 3 : 2;
      }
    const kids = get(node, 'K');
    const below = visit(kids, page);
    const most = Math.max(change(kids ? own : page), below);
    if (below === 3 || (!kids && most === 3)) {
      if (value?.kind === 'ref') removed.add(value.num);
      return 3;
    }
    if (gone(own)) set(node, 'Pg', undefined);
    if (most) for (const key of REPEATS) set(node, key, undefined);
    if (most > 1) set(node, ALTERNATE, undefined);
    return Math.min(most, 2);
  };
  const structure = resolveValue(pdf, get(root, 'StructTreeRoot'));
  if (!structure) return;
  if (visit(structure) === 3) set(structure, 'K', undefined);
  const parents = get(structure, 'ParentTree');
  if (!scrub.deleted || !parents) return;
  const kept = new Set<string>();
  for (const num of [...tree, ...listed, ...taggedObjects]) {
    const obj = pdf.object(num).value;
    const key = get(obj, 'StructParents') ?? get(obj, 'StructParent');
    if (key?.kind === 'atom') kept.add(key.raw);
  }
  // A single number-tree leaf needs no /Limits to update as pages go.
  const entries = numberTree(pdf, parents)
    .filter(([key]) => kept.has(key))
    .flatMap(([raw, value]): Value[] => [{ kind: 'atom', raw }, value]);
  set(structure, 'ParentTree', {
    kind: 'dict',
    pairs: [{ key: '/Nums', value: { kind: 'array', items: entries } }],
  });
}
