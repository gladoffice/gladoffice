// SPDX-License-Identifier: Apache-2.0
/**
 * The form fields of pages PDFium copied into a new document (pdf-page-tools.md, Form
 * fields in extracted pages). PDFium copies the widgets but skips every /Parent, so a copied
 * widget still names its field by the source's object number.
 */
import { get, resolveValue, rewriteCanonicalPdf, set } from './compact';
import type { CanonicalPdf, EditablePdf, Ref, Value } from './compact';

const NULL: Value = { kind: 'atom', raw: 'null' };
// another page's content or the whole source would travel with the copy
const NOT_COPIED = new Set(['/Page', '/Pages', '/Catalog']);
const FORM_KEYS = ['DA', 'DR', 'Q', 'NeedAppearances'];

/**
 * `pages` pairs each source page's object number with its copy's; `source` is a decrypted
 * full save of the source. Bytes that cannot be rewritten come back as they are.
 */
export function withCopiedFields(
  bytes: Uint8Array,
  source: CanonicalPdf,
  pages: [number, number][],
): Uint8Array {
  try {
    return rewriteCanonicalPdf(bytes, { mutate: (pdf) => copyFields(pdf, source, pages) });
  } catch {
    return bytes;
  }
}

function copyFields(pdf: EditablePdf, source: CanonicalPdf, pages: [number, number][]): void {
  const root = (doc: CanonicalPdf) => resolveValue(doc, get(doc.trailer, 'Root'));
  const form = resolveValue(source, get(root(source)!, 'AcroForm'));
  if (form?.kind !== 'dict') return;
  const annots = (doc: CanonicalPdf, page: number) => {
    const list = resolveValue(doc, get(doc.object(page).value, 'Annots'));
    return list?.kind === 'array' ? list.items : [];
  };
  const copies = new Map<number, Ref>();
  for (const [from, to] of pages) {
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
    const ref = pdf.add(NULL, object.stream);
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
  for (const widget of [...copies.values()]) {
    let child: { ref: Ref; dict: Value } = { ref: widget, dict: pdf.object(widget.num).value };
    let parent = get(child.dict, 'Parent');
    const subtype = get(child.dict, 'Subtype');
    if (subtype?.kind !== 'atom' || subtype.raw !== '/Widget') {
      // a popup's parent is a comment copied with it
      set(child.dict, 'Parent', parent?.kind === 'ref' ? copies.get(parent.num) : undefined);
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
  const acroForm: Value = {
    kind: 'dict',
    pairs: [{ key: '/Fields', value: { kind: 'array', items: roots } }],
  };
  for (const key of FORM_KEYS) {
    const value = get(form, key);
    if (value) set(acroForm, key, copy(value));
  }
  set(root(pdf)!, 'AcroForm', acroForm);
}
