// SPDX-License-Identifier: Apache-2.0
/**
 * Copied form fields become fields of their own (pdf-page-tools.md, Form fields on
 * duplicated pages). PDFium copies a page's widgets but skips /Parent, so a copied widget
 * is either a kid of the original's field that the field does not list, or a copy of a
 * widget that is its own field, with the same name, that the form does not list.
 */
import { get, resolveValue, rewriteCanonicalPdf, set } from './compact';
import type { EditablePdf, Ref, Value } from './compact';
import { stringEncryptor } from './stringSecurity';

/**
 * `names` maps a copied widget's object number to its field's new partial name. Bytes that
 * cannot be rewritten come back as they are, the copies sharing the original's name.
 */
export function separateCopiedFields(
  bytes: Uint8Array,
  names: ReadonlyMap<number, string>,
): Uint8Array {
  try {
    return rewriteCanonicalPdf(bytes, { mutate: (pdf) => separate(pdf, names) });
  } catch {
    return bytes;
  }
}

function separate(pdf: EditablePdf, names: ReadonlyMap<number, string>): void {
  const at = (value: Value | undefined, key: string) => value && resolveValue(pdf, get(value, key));
  const fields = at(at(at(pdf.trailer, 'Root'), 'AcroForm'), 'Fields');
  if (fields?.kind !== 'array') return;
  const present = new Set(pdf.numbers);
  const encode = stringEncryptor(pdf, []);
  const join = (parent: Value | undefined, ref: Ref) => {
    const kids = parent?.kind === 'ref' ? at(pdf.object(parent.num).value, 'Kids') : fields;
    if (kids?.kind === 'array') kids.items.push(ref);
  };
  const clones = new Map<number, Ref>();
  for (const [num, name] of names) {
    if (!present.has(num)) continue;
    const widget = pdf.object(num);
    const ref: Ref = { kind: 'ref', num, gen: widget.gen };
    const parent = get(widget.value, 'Parent');
    if (get(widget.value, 'T')) {
      set(widget.value, 'T', encode(name, num, widget.gen));
      join(parent, ref);
      continue;
    }
    if (parent?.kind !== 'ref' || !present.has(parent.num)) continue;
    let clone = clones.get(parent.num);
    if (!clone) {
      const field = pdf.object(parent.num).value;
      if (!get(field, 'T')) continue;
      const copy = structuredClone(field);
      set(copy, 'Kids', { kind: 'array', items: [] });
      clone = pdf.add(copy);
      set(copy, 'T', encode(name, clone.num, clone.gen));
      join(get(field, 'Parent'), clone);
      clones.set(parent.num, clone);
    }
    set(widget.value, 'Parent', clone);
    join(clone, ref);
  }
}
