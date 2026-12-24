// SPDX-License-Identifier: Apache-2.0
/**
 * The form fields of pages PDFium copied into another document (pdf-page-tools.md, Form
 * fields in extracted pages and in added pages). PDFium copies the widgets but skips every /Parent, so a copied
 * widget still names its field by the source's object number.
 */
import { get, pageNumbers, resolveValue, rewriteCanonicalPdf, set } from './compact';
import type { CanonicalPdf, EditablePdf, Ref, Value } from './compact';
import { renameInActions } from './form-rename';
import { isText, readText, textValue } from './stringSecurity';

const NULL: Value = { kind: 'atom', raw: 'null' };
// another page's content or the whole source would travel with the copy
const NOT_COPIED = new Set(['/Page', '/Pages', '/Catalog']);
const EMPTY: Value = { kind: 'dict', pairs: [] };
const FIELD_DEFAULTS = new Set(['DA', 'Q']);
const FORM_KEYS = ['DA', 'DR', 'Q', 'NeedAppearances'];

export interface PageSource {
  source: () => CanonicalPdf;
  pages: [number, number][];
}

/**
 * `pages` pairs each source page's object number with its copy's; `source` reads a
 * decrypted full save of it. One rewrite serves every source; bytes that cannot be rewritten
 * come back as they are.
 */
export function withCopiedFields(bytes: Uint8Array, sources: readonly PageSource[]): Uint8Array {
  try {
    return rewriteCanonicalPdf(bytes, {
      mutate: (pdf) => sources.forEach(({ source, pages }) => copyFields(pdf, source(), pages)),
    });
  } catch {
    return bytes;
  }
}

function copyFields(pdf: EditablePdf, source: CanonicalPdf, pages: [number, number][]): void {
  const root = (doc: CanonicalPdf) => resolveValue(doc, get(doc.trailer, 'Root'));
  const form: Value = resolveValue(source, get(root(source)!, 'AcroForm')) ?? EMPTY;
  // strings of a protected file are encrypted for their own object: no field is added to it
  const locked = !!get(pdf.trailer, 'Encrypt');
  const annots = (doc: CanonicalPdf, page: number) => {
    const list = resolveValue(doc, get(doc.object(page).value, 'Annots'));
    return list?.kind === 'array' ? list.items : [];
  };
  const copies = new Map<number, Ref>();
  const present = pageNumbers(pdf);
  for (const [from, to] of pages) {
    if (!present.has(to)) continue; // deleted since
    const target = annots(pdf, to);
    annots(source, from).forEach((item, k) => {
      const copy = target[k];
      if (item.kind === 'ref' && copy?.kind === 'ref') copies.set(item.num, copy);
    });
  }
  const fields = new Map<number, Ref>();
  const copy = (value: Value): Value => {
    if (value.kind === 'array') return { kind: 'array', items: value.items.map(copy) };
    if (value.kind === 'dict')
      return {
        kind: 'dict',
        pairs: value.pairs.map((p) => ({ key: p.key, value: copy(p.value) })),
      };
    if (value.kind !== 'ref') return value;
    const known = copies.get(value.num) ?? fields.get(value.num);
    if (known) return known;
    const object = source.object(value.num);
    const type = get(object.value, 'Type');
    const annotation = !!get(object.value, 'Subtype') && !!get(object.value, 'Rect');
    // a field reached through an action (a Reset button's /Fields) would bring its
    // value and, through its parent and kids, those of the pages left out
    const field = ['FT', 'T', 'Kids', 'Parent'].some((key) => get(object.value, key));
    if (annotation || field || (type?.kind === 'atom' && NOT_COPIED.has(type.raw))) return NULL;
    const ref = pdf.add(NULL, object.stream?.slice());
    copies.set(value.num, ref);
    pdf.object(ref.num).value = copy(object.value);
    return ref;
  };
  // a signature's value covers the source's bytes, so in the copy it could only be invalid
  const unsign = (dict: Value) => {
    const type = get(dict, 'FT');
    if (type?.kind !== 'atom' || type.raw !== '/Sig') return;
    set(dict, 'V', undefined);
    set(dict, 'Lock', undefined);
  };
  const roots: Ref[] = [];
  const annotations = [...copies];
  for (const [num, widget] of annotations) {
    let child: { ref: Ref; dict: Value } = { ref: widget, dict: pdf.object(widget.num).value };
    // the copy's own number can name anything here, or nothing once the save is rewritten
    let parent = get(source.object(num).value, 'Parent');
    const subtype = get(child.dict, 'Subtype');
    if (subtype?.kind !== 'atom' || subtype.raw !== '/Widget') {
      // a popup's parent is a comment copied with it
      set(child.dict, 'Parent', parent?.kind === 'ref' ? copies.get(parent.num) : undefined);
      continue;
    }
    if (locked) {
      set(child.dict, 'Parent', undefined);
      continue;
    }
    unsign(child.dict);
    let attached = false;
    while (parent?.kind === 'ref') {
      let ref = fields.get(parent.num);
      const field = ref ? undefined : source.object(parent.num).value;
      if (!ref) {
        // the field's own entries; its kids are only those the copy holds
        const pairs = field?.kind === 'dict' ? field.pairs : [];
        ref = pdf.add({
          kind: 'dict',
          pairs: [
            ...pairs
              .filter((p) => p.key !== '/Kids' && p.key !== '/Parent')
              .map((p) => ({ key: p.key, value: copy(p.value) })),
            { key: '/Kids', value: { kind: 'array', items: [] } },
          ],
        });
        fields.set(parent.num, ref);
        unsign(pdf.object(ref.num).value);
      }
      const dict = pdf.object(ref.num).value;
      const kids = get(dict, 'Kids');
      if (kids?.kind === 'array') kids.items.push(child.ref);
      set(child.dict, 'Parent', ref);
      child = { ref, dict };
      if (!field) {
        attached = true;
        break;
      }
      parent = get(field, 'Parent');
    }
    if (!attached && (get(child.dict, 'T') || get(child.dict, 'FT'))) roots.push(child.ref);
  }
  if (!roots.length) return;
  let own = resolveValue(pdf, get(root(pdf)!, 'AcroForm'));
  const joined = own?.kind === 'dict';
  if (!own || !joined) set(root(pdf)!, 'AcroForm', (own = { kind: 'dict', pairs: [] }));
  const append = (key: string, refs: Ref[]) => {
    const list = resolveValue(pdf, get(own, key));
    if (list?.kind === 'array') list.items.push(...refs);
    else if (refs.length) set(own, key, { kind: 'array', items: refs });
  };
  const dictOf = (ref: Ref) => pdf.object(ref.num).value;
  const names = freeNames(pdf, resolveValue(pdf, get(own, 'Fields')), roots.map(dictOf));
  if ([...names].some(([name, next]) => name !== next))
    renameInActions(
      pdf,
      [...annotations.map(([, ref]) => ref), ...fields.values()].map(dictOf),
      names,
    );
  append('Fields', roots);
  const order = resolveValue(source, get(form, 'CO'));
  if (order?.kind === 'array')
    append(
      'CO',
      order.items.flatMap(
        (v) => (v.kind === 'ref' && (fields.get(v.num) ?? copies.get(v.num))) || [],
      ),
    );
  // what `theirs` has and `mine` lacks, in the resource dictionaries of /DR too
  const fill = (mine: Value, theirs: Value | undefined, depth: number) => {
    if (mine.kind !== 'dict' || theirs?.kind !== 'dict') return;
    for (const { key, value } of theirs.pairs) {
      const have = mine.pairs.find((pair) => pair.key === key)?.value;
      if (!have) mine.pairs.push({ key, value: copy(value) });
      else if (depth) fill(resolveValue(pdf, have)!, resolveValue(source, value), depth - 1);
    }
  };
  for (const key of FORM_KEYS) {
    const value = get(form, key);
    if (!value) continue;
    const entry: Value = { kind: 'dict', pairs: [{ key: `/${key}`, value }] };
    // the fields the file already had keep their own defaults
    if (joined && FIELD_DEFAULTS.has(key)) for (const ref of roots) fill(dictOf(ref), entry, 0);
    else fill(own, entry, 2);
  }
}

/**
 * Names the top-level fields `added` apart from the form's own, as Duplicate does: a taken
 * name gets the first free `_2`, `_3`…. Returns every added name with its new one.
 */
function freeNames(pdf: CanonicalPdf, own: Value | undefined, added: Value[]): Map<string, string> {
  const nameOf = (field: Value | undefined) => {
    const name = field && resolveValue(pdf, get(field, 'T'));
    return name && isText(name) ? readText(name) : '';
  };
  const taken = new Set(
    own?.kind === 'array' ? own.items.map((item) => nameOf(resolveValue(pdf, item))) : [],
  );
  const names = new Map(added.map((field) => [nameOf(field), nameOf(field)]));
  names.delete('');
  for (const name of names.keys()) {
    let next = name;
    for (let n = 2; taken.has(next) || (next !== name && names.has(next)); n++)
      next = `${name}_${n}`;
    names.set(name, next);
  }
  for (const field of added) {
    const name = nameOf(field);
    if (names.has(name) && names.get(name) !== name) set(field, 'T', textValue(names.get(name)!));
  }
  return names;
}
