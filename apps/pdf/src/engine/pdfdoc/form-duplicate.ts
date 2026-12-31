// SPDX-License-Identifier: Apache-2.0
/**
 * Copied form fields become fields of their own (pdf-page-tools.md, Form fields on
 * duplicated pages). PDFium copies a page's widgets but skips /Parent, so a copied widget
 * is either a kid of the original's field that the field does not list, or a copy of a
 * widget that is its own field, with the same name, that the form does not list.
 */
import { get, resolveValue, rewriteCanonicalPdf, set } from './compact';
import { renameInActions } from './form-rename';
import type { EditablePdf, Ref, Value } from './compact';
import { stringEncryptor } from './stringSecurity';

/** The widgets that one Duplicate copied. */
export interface CopiedFields {
  /** By the copy's object number: its field's new partial name, and the original widget. */
  widgets: ReadonlyMap<number, { name: string; from: number }>;
  /** Every full field name of the document, with the one its copy has where it was copied. */
  names: ReadonlyMap<string, string>;
}

/**
 * Bytes that cannot be rewritten come back as they are, the copies sharing the original's name.
 */
export function separateCopiedFields(
  bytes: Uint8Array,
  copies: readonly CopiedFields[],
): Uint8Array {
  try {
    return rewriteCanonicalPdf(bytes, {
      mutate: (pdf) => copies.forEach((copied) => separate(pdf, copied)),
    });
  } catch {
    return bytes;
  }
}

function separate(pdf: EditablePdf, { widgets, names }: CopiedFields): void {
  const at = (value: Value | undefined, key: string) => value && resolveValue(pdf, get(value, key));
  const form = at(at(pdf.trailer, 'Root'), 'AcroForm');
  const fields = at(form, 'Fields');
  if (fields?.kind !== 'array') return;
  const present = new Set(pdf.numbers);
  const encode = stringEncryptor(pdf, []);
  const join = (parent: Value | undefined, ref: Ref) => {
    const kids = parent?.kind === 'ref' ? at(pdf.object(parent.num).value, 'Kids') : fields;
    if (kids?.kind === 'array') kids.items.push(ref);
  };
  /** By the original field. */
  const copies = new Map<number, Ref>();
  for (const [num, { name, from }] of widgets) {
    if (!present.has(num)) continue;
    const widget = pdf.object(num);
    const ref: Ref = { kind: 'ref', num, gen: widget.gen };
    const parent = get(widget.value, 'Parent');
    if (get(widget.value, 'T')) {
      set(widget.value, 'T', encode(name, num, widget.gen));
      join(parent, ref);
      copies.set(from, ref);
      continue;
    }
    if (parent?.kind !== 'ref' || !present.has(parent.num)) continue;
    let clone = copies.get(parent.num);
    if (!clone) {
      const field = pdf.object(parent.num).value;
      if (!get(field, 'T')) continue;
      const copy = structuredClone(field);
      ownActions(pdf, copy);
      set(copy, 'Kids', { kind: 'array', items: [] });
      clone = pdf.add(copy);
      set(copy, 'T', encode(name, clone.num, clone.gen));
      join(get(field, 'Parent'), clone);
      copies.set(parent.num, clone);
    }
    set(widget.value, 'Parent', clone);
    join(clone, ref);
  }
  const order = at(form, 'CO');
  if (order?.kind === 'array')
    order.items.push(
      ...order.items.flatMap((item) => (item.kind === 'ref' && copies.get(item.num)) || []),
    );
  // the scripts of a protected file are encrypted, and its fields are not copied (duplicatePages)
  if (get(pdf.trailer, 'Encrypt')) return;
  const named = [...widgets.keys()].filter((num) => present.has(num));
  renameInActions(
    pdf,
    [...named, ...[...copies.values()].map(({ num }) => num)].map((num) => pdf.object(num).value),
    names,
  );
}

/** Gives a copied field actions of its own, as the original's scripts keep the names they have. */
function ownActions(pdf: EditablePdf, field: Value): void {
  /** By the original's object: two events can share an action, and a chain come back to itself. */
  const made = new Map<number, Ref>();
  const own = (value: Value, key: string): Value => {
    if (value.kind === 'array')
      return { kind: 'array', items: value.items.map((v) => own(v, key)) };
    if (value.kind !== 'ref') {
      if (value.kind === 'dict')
        for (const next of key === 'AA'
          ? value.pairs.map((pair) => pair.key.slice(1))
          : ['JS', 'Next']) {
          const held = get(value, next);
          if (held) set(value, next, own(held, next));
        }
      return value;
    }
    const known = made.get(value.num);
    if (known) return known;
    const object = pdf.object(value.num);
    const copy = pdf.add({ kind: 'atom', raw: 'null' }, object.stream);
    made.set(value.num, copy);
    pdf.object(copy.num).value = own(structuredClone(object.value), key);
    return copy;
  };
  for (const key of ['A', 'AA']) {
    const held = get(field, key);
    if (held) set(field, key, own(held, key));
  }
}
