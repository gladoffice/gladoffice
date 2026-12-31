// SPDX-License-Identifier: Apache-2.0
import { isSigned } from '../../app/document/saveDocument';
import { isPdfError } from '../errors';
import { PdfDocument } from '../pdfium/document';
import { flattenForms } from '../pdfium/forms';
import { listRedactions } from '../pdfium/redact';
import { renderPage } from '../pdfium/render';
import { isEncrypted } from '../pdfium/security';
import { closeXrefGaps, linkInfo } from '../pdfium/xref';
import {
  get,
  name,
  pageNumbers,
  readCanonicalPdf,
  resolveValue,
  rewriteCanonicalPdf,
  set,
  type CanonicalPdf,
  type EditablePdf,
  type Ref,
  type Value,
} from './compact';
import {
  array,
  atom,
  dict,
  drawingCopier,
  hiddenLayer,
  items,
  pairs,
  raw,
  refuse,
  type Category,
  type Drop,
} from './clean-drawing';
import { isText, readText } from './stringSecurity';

/** The copy, and what the original has besides, by kind. */
export interface CleanCopy {
  bytes: Uint8Array;
  found: { id: Category; count: number; items: string[]; default: false }[];
}

const categories = new Map(
  Object.entries<Category>({
    Metadata: 'properties',
    AF: 'attachments',
    EmbeddedFiles: 'attachments',
    FileAttachment: 'attachments',
    JavaScript: 'scripts',
    AA: 'scripts',
    OpenAction: 'scripts',
    JS: 'scripts',
    Next: 'scripts',
    StructTreeRoot: 'tags',
    MarkInfo: 'tags',
    StructParents: 'tags',
    StructParent: 'tags',
    Properties: 'tags',
    ActualText: 'tags',
    Alt: 'tags',
  }),
);
function reader(pdf: CanonicalPdf) {
  const resolve = (v?: Value) => resolveValue(pdf, v);
  const at = (v: Value | undefined, k: string) => v && resolve(get(v, k));
  const root = at(pdf.trailer, 'Root')!;
  return { resolve, at, root };
}

function omitted(v: Value | undefined, structural: string[], drop: Drop) {
  for (const { key } of pairs(v)) if (!structural.includes(name(key))) drop(name(key));
}

function checkSource(pdf: CanonicalPdf, drop: Drop) {
  const { resolve, at, root } = reader(pdf);
  if (get(root, 'Perms')) refuse('Use an unsigned copy of this signed PDF.');
  const form = at(root, 'AcroForm');
  if (at(form, 'XFA')) refuse('Export the XFA form to a regular PDF first.');
  omitted(form, ['Fields'], drop);
  const layers = at(root, 'OCProperties'),
    config = at(layers, 'D');
  const on = items(at(config, 'ON')).map(resolve);
  if (
    items(at(config, 'OFF')).length ||
    (raw(at(config, 'BaseState')) === '/OFF' &&
      items(at(layers, 'OCGs')).some((g) => !on.includes(resolve(g))))
  )
    hiddenLayer();
  let widgets = false;
  // With every layer on, only a Not can hide.
  const hasNot = (v?: Value): boolean =>
    items(v).some((item) => raw(resolve(item)) === '/Not' || hasNot(resolve(item)));
  function check(v: Value) {
    if (v.kind === 'array') v.items.forEach(check);
    if (v.kind !== 'dict') return;
    if (raw(at(v, 'Subtype')) === '/Widget') {
      widgets = true;
      if (get(v, 'AA')) drop('AA');
      if (get(v, 'A')) drop('Action', 'scripts');
    }
    const type = raw(at(v, 'Type'));
    if (type === '/OCG')
      for (const use of ['View', 'Print', 'Export'])
        if (raw(at(at(at(v, 'Usage'), use), use + 'State')) === '/OFF') hiddenLayer();
    if (
      type === '/OCMD' &&
      (hasNot(at(v, 'VE')) || ['/AnyOff', '/AllOff'].includes(raw(at(v, 'P'))))
    )
      hiddenLayer();
    for (const { value } of v.pairs) check(value);
  }
  for (const num of pdf.numbers) check(pdf.object(num).value);
  const seen = new Set<Value>();
  function field(v: Value) {
    const f = resolve(v);
    if (!f || seen.has(f)) return;
    seen.add(f);
    const children = items(at(f, 'Kids')).filter((child) => {
      const item = resolve(child);
      return raw(at(item, 'Subtype')) !== '/Widget' || at(item, 'T');
    });
    if (children.length) children.forEach(field);
    else drop('Field', 'form-data');
    if (raw(at(f, 'Subtype')) !== '/Widget') {
      if (get(f, 'AA')) drop('AA');
      if (get(f, 'A')) drop('Action', 'scripts');
    }
  }
  items(at(form, 'Fields')).forEach(field);
  if (widgets && !seen.size) drop('Widget', 'form-data');
  return widgets;
}

function rebuild(pdf: EditablePdf, drop: Drop) {
  const { at, resolve, root } = reader(pdf);
  const { fields, pageDrawing, reportUnused } = drawingCopier(pdf, drop);
  const base = at(at(root, 'URI'), 'Base');
  const catalog = fields(root, 'catalog');
  set(catalog, 'Type', atom('/Catalog'));
  const tree = dict(),
    parent = pdf.add(tree);
  set(tree, 'Type', atom('/Pages'));
  set(catalog, 'Pages', parent);
  const pages = new Map([...pageNumbers(pdf)].map((n) => [n, pdf.add(dict())]));
  set(tree, 'Kids', array([...pages.values()]));
  set(tree, 'Count', atom(pages.size));
  omitted(pdf.trailer, ['Type', 'Root', 'Info', 'Size', 'ID', 'DecodeParms'], drop);
  for (const { key } of pairs(at(pdf.trailer, 'Info')))
    if (name(key) !== 'Producer') drop(name(key), 'properties');
  const names = at(root, 'Names');
  omitted(names, ['Dests'], drop);
  const named = new Map<string, Value>();
  for (const { key, value } of pairs(at(root, 'Dests'))) named.set(name(key), value);
  const seen = new Set<Value>();
  function destinations(node?: Value) {
    if (!node || seen.has(node)) return;
    seen.add(node);
    omitted(node, ['Names', 'Kids', 'Limits'], drop);
    const list = items(at(node, 'Names'));
    for (let i = 0; i + 1 < list.length; i += 2) {
      const key = resolve(list[i]);
      if (key && isText(key)) named.set(readText(key), list[i + 1]);
    }
    for (const kid of items(at(node, 'Kids'))) destinations(resolve(kid));
  }
  destinations(at(names, 'Dests'));
  // The Base goes with the old catalog, so a relative address takes it in.
  function absolute(uri: Value) {
    if (!base || !isText(base)) return uri;
    try {
      const href = new URL(readText(uri), readText(base)).href;
      return atom('(' + href.replace(/[\\()]/g, '\\$&') + ')');
    } catch {
      return uri;
    }
  }
  function target(v: Value, out: Value) {
    const action = at(v, 'A'),
      s = raw(at(action, 'S'));
    let dest = at(v, 'Dest');
    if (action) {
      omitted(action, ['Type', 'S', s === '/URI' ? 'URI' : 'D'], drop);
      const uri = at(action, 'URI');
      if (s === '/URI' && uri && isText(uri)) {
        const a = dict();
        set(a, 'S', atom('/URI'));
        set(a, 'URI', absolute(uri));
        set(out, 'A', a);
        return true;
      }
      if (s === '/GoTo') dest = at(action, 'D');
      else {
        drop(s.slice(1) || 'Action', 'scripts');
        return false;
      }
    }
    if (dest?.kind === 'atom')
      dest = resolve(named.get(isText(dest) ? readText(dest) : name(dest.raw)));
    if (dest?.kind === 'dict') {
      omitted(dest, ['D'], drop);
      dest = at(dest, 'D');
    }
    const [page, mode, ...coords] = items(dest);
    const ref = page?.kind === 'ref' && pages.get(page.num);
    const fit = raw(resolve(mode));
    const args = coords.map(resolve);
    const count = new Map([
      ['/XYZ', 3],
      ['/Fit', 0],
      ['/FitH', 1],
      ['/FitV', 1],
      ['/FitR', 4],
      ['/FitB', 0],
      ['/FitBH', 1],
      ['/FitBV', 1],
    ]);
    if (
      !ref ||
      count.get(fit) !== args.length ||
      !args.every((a) => raw(a) === 'null' || (!!raw(a) && Number.isFinite(Number(raw(a)))))
    )
      return false;
    set(out, 'Dest', array([ref, atom(fit), ...(args as Value[])]));
    return true;
  }
  const ancestors = new Set<Value>();
  for (const [n, ref] of pages) {
    const page = pdf.object(n).value,
      out = pdf.object(ref.num).value;
    const inherited = ['MediaBox', 'CropBox', 'Rotate'];
    const path = new Set<Value>();
    for (let p = at(page, 'Parent'); p; p = at(p, 'Parent')) {
      if (path.has(p)) refuse('Cannot read the page tree.');
      path.add(p);
      if (!ancestors.has(p)) {
        ancestors.add(p);
        omitted(p, ['Type', 'Kids', 'Parent', 'Count', 'Resources', ...inherited], drop);
      }
      for (const key of inherited) if (!get(page, key)) set(page, key, get(p, key));
    }
    const uses = new Set<string>();
    Object.assign(out, fields(page, 'page', uses));
    set(out, 'Type', atom('/Page'));
    set(out, 'Parent', parent);
    pageDrawing(page, out, uses);
    const links: Value[] = [];
    for (const item of items(at(page, 'Annots'))) {
      const annot = resolve(item)!;
      const subtype = raw(at(annot, 'Subtype')).slice(1);
      if (subtype === 'Link') {
        const link = fields(annot, 'link');
        if (target(annot, link)) links.push(pdf.add(link));
        else if (!get(annot, 'A')) drop('Link');
      } else if (subtype !== 'Popup' && subtype !== 'Widget') {
        drop(subtype || 'Annotation', subtype === 'FileAttachment' ? 'attachments' : 'comments');
        if (get(annot, 'AA')) drop('AA');
      }
    }
    if (links.length) set(out, 'Annots', array(links));
  }
  function children(from: Value, to: Value, ref: Ref) {
    let prev: Ref | undefined;
    for (let child = at(from, 'First'); child && !seen.has(child); child = at(child, 'Next')) {
      seen.add(child);
      const item = fields(child, 'outline'),
        next = pdf.add(item);
      target(child, item);
      set(item, 'Parent', ref);
      if (prev) {
        set(pdf.object(prev.num).value, 'Next', next);
        set(item, 'Prev', prev);
      } else set(to, 'First', next);
      children(child, item, next);
      prev = next;
    }
    set(to, 'Last', prev);
  }
  reportUnused();
  const outlines = at(root, 'Outlines');
  if (outlines) {
    const out = dict(),
      ref = pdf.add(out);
    omitted(outlines, ['Type', 'First', 'Last', 'Count'], drop);
    set(out, 'Type', atom('/Outlines'));
    const count = raw(at(outlines, 'Count'));
    if (/^-?\d+$/.test(count)) set(out, 'Count', atom(count));
    children(outlines, out, ref);
    set(catalog, 'Outlines', ref);
  }
  Object.assign(pdf.trailer, dict());
  set(pdf.trailer, 'Root', pdf.add(catalog));
}

/** Whether both files draw every page alike, whatever the copy left out. */
function sameLook(a: PdfDocument, b: PdfDocument) {
  if (a.pageCount !== b.pageCount) return false;
  for (let i = 0; i < a.pageCount; i++) {
    const { width, height } = a.pageInfo(i);
    const [x, y] = [a, b].map((doc) => {
      const scale = Math.min(1, 800 / Math.max(width, height));
      const { data } = renderPage(doc, i, { scale, annotations: false, forms: false });
      doc.releasePage(i);
      return new Uint32Array(data.buffer);
    });
    if (x!.length !== y!.length || x!.some((v, at) => v !== y![at])) return false;
  }
  return true;
}

const password = 'Remove the password from the protected PDF first.';
export async function cleanPdf(input: Uint8Array): Promise<CleanCopy> {
  const doc = await PdfDocument.open(input).catch((error) => {
    if (isPdfError(error, 'NEEDS_PASSWORD') || isPdfError(error, 'UNSUPPORTED_SECURITY'))
      refuse(password);
    throw error;
  });
  try {
    if (isEncrypted(doc)) refuse(password);
    if (isSigned(doc)) refuse('Use an unsigned copy of this signed PDF.');
    const inventory = new Map<Category, { count: number; items: Set<string> }>();
    const drop: Drop = (key, id = categories.get(key) ?? 'other') => {
      const entries = inventory.get(id) ?? { count: 0, items: new Set<string>() };
      entries.count++;
      entries.items.add(key.slice(0, 80));
      inventory.set(id, entries);
    };
    const save = () => {
      const raw = doc.rawSave({ withoutSecurity: true });
      return linkInfo(raw.bytes, () => raw.infoKey);
    };
    // Loading pages to list marks generates link appearances that were never in the file.
    let source = save();
    if (listRedactions(doc).length)
      refuse('Apply the redactions first. Cleaning would leave the text under the marks.');
    if (checkSource(readCanonicalPdf(source), drop)) {
      await flattenForms(doc);
      source = save();
    }
    const bytes = closeXrefGaps(
      rewriteCanonicalPdf(source, { mutate: (pdf) => rebuild(pdf, drop) }),
    );
    const result = await PdfDocument.open(bytes);
    try {
      if (!sameLook(doc, result))
        refuse('The rewritten pages would not look the same. Keep the original PDF.');
    } finally {
      result.dispose();
    }
    const found = Array.from(inventory, ([id, entries]) => ({
      id,
      count: entries.count,
      items: [...entries.items],
      default: false as const,
    }));
    return { bytes, found };
  } finally {
    doc.dispose();
  }
}
