// SPDX-License-Identifier: Apache-2.0
/** Form field values: export as XFDF, import of XFDF and FDF. */
import type { PdfDocument } from '../pdfium/document';
import {
  allFields,
  buttonExport,
  FIELD,
  optionReader,
  setFieldValue,
  storedValue,
  type FormField,
} from '../pdfium/forms';
import { toLatin1 } from '../text/pdfdoc/bytes';
import { parseFdfValues } from './fdf';
import { escapeMarkup } from '@gladoffice/platform/escape';
import { attr, kidsEl, parseXml, textOf, type XEl } from '@gladoffice/gladformat';

const isButton = ({ type }: FormField) => type === FIELD.CHECKBOX || type === FIELD.RADIOBUTTON;

export function exportXfdf(doc: PdfDocument, fileName = ''): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<xfdf xmlns="http://ns.adobe.com/xfdf/" xml:space="preserve">',
  ];
  if (fileName) lines.push(`  <f href="${escapeMarkup(fileName)}"/>`);
  lines.push('  <fields>');
  const stored = optionReader(doc);
  const values = new Map<string, string[]>();
  for (const { pageIndex, field } of allFields(doc)) {
    if (field.type === FIELD.PUSHBUTTON || field.type === FIELD.SIGNATURE || !field.name) continue;
    // the buttons of one name are one field, whose value is the one that is on
    if (isButton(field) && field.checked)
      values.set(field.name, [buttonExport(doc, pageIndex, field.index)]);
    if (values.has(field.name)) continue;
    if (isButton(field)) values.set(field.name, ['Off']);
    else if (field.type === FIELD.LISTBOX) {
      const options = stored(pageIndex, field.index);
      const chosen = field.options!.flatMap((o, i) => (o.selected ? [options[i] ?? o.label] : []));
      // an empty value takes the choices away on import; without one they stay
      values.set(field.name, chosen.length ? chosen : ['']);
    } else values.set(field.name, [storedValue(field)]);
  }
  for (const [name, list] of values) {
    lines.push(`    <field name="${escapeMarkup(name)}">`);
    // a reader takes a line break written as itself for a line feed
    for (const v of list)
      lines.push(`      <value>${escapeMarkup(v).replaceAll('\r', '&#xD;')}</value>`);
    lines.push('    </field>');
  }
  lines.push('  </fields>', '</xfdf>');
  return lines.join('\n');
}

interface ImportResult {
  applied: number;
  missing: string[];
}

/** Set field values by name from a form data file, XFDF or FDF. */
export function importFormData(doc: PdfDocument, bytes: Uint8Array): ImportResult {
  return toLatin1(bytes.subarray(0, 1024)).includes('%FDF-')
    ? fill(doc, parseFdfValues(toLatin1(bytes)), true)
    : importXfdf(doc, new TextDecoder().decode(bytes));
}

export const importXfdf = (doc: PdfDocument, xml: string): ImportResult =>
  fill(doc, parseXfdfValues(xml), false);

/** `states`: a button's value is the name of its state, as in a PDF, before its export value. */
function fill(doc: PdfDocument, values: Map<string, string[]>, states: boolean): ImportResult {
  const fields = allFields(doc);
  const stored = optionReader(doc);
  const result: ImportResult = { applied: 0, missing: [] };
  for (const [name, vals] of values) {
    const matches = fields.filter((f) => f.field.name === name);
    if (!matches.length) {
      result.missing.push(name);
      continue;
    }
    const first = vals[0] ?? '';
    const buttons = matches.filter(({ field }) => isButton(field));
    let off = !first || first === 'Off';
    const byState = () => buttons.filter(({ field }) => field.exportValue === first);
    const byValue = () =>
      buttons.filter((b) => buttonExport(doc, b.pageIndex, b.field.index) === first);
    // a state of one button can be the value of another (states 0, 1, 2 for the values 1, 2, 3)
    let on: typeof buttons = [];
    for (const find of states ? [byState, byValue] : [byValue, byState])
      if (!off && !on.length) on = find();
    // another program has words of its own for a check box
    const names = new Set(buttons.map(({ field }) => field.exportValue));
    if (!off && !on.length && names.size === 1 && buttons[0]!.field.type === FIELD.CHECKBOX) {
      off = /^(off|no|false|0)$/i.test(first);
      if (!off) on = buttons;
    }
    if (off || on.length) {
      // off goes first: it is the whole group's value
      for (const { pageIndex, field } of buttons) setFieldValue(doc, pageIndex, field.index, false);
      // the last one ticked is on: of two buttons with one value, the first
      for (const { pageIndex, field } of on.reverse())
        setFieldValue(doc, pageIndex, field.index, true);
      result.applied += buttons.length;
    }
    for (const { pageIndex, field } of matches) {
      if (isButton(field) || field.type === FIELD.PUSHBUTTON || field.type === FIELD.SIGNATURE)
        continue;
      if (field.type === FIELD.LISTBOX) {
        const options = stored(pageIndex, field.index);
        const labels = field.options!.map((o) => o.label);
        const label = (value: string) => labels[options.indexOf(value)] ?? value;
        // an empty value alone is a list without a choice, even where an option stores nothing
        const chosen = vals.some(Boolean) ? vals.map(label) : [];
        if (chosen.length && !chosen.some((value) => labels.includes(value))) continue;
        setFieldValue(doc, pageIndex, field.index, chosen);
      } else setFieldValue(doc, pageIndex, field.index, first, field.type === FIELD.COMBOBOX);
      result.applied++;
    }
  }
  return result;
}

/** The values by full field name: `<field name="a"><field name="b">` is `a.b`. */
export function parseXfdfValues(xml: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const read = (parent: XEl, path: string[]) => {
    for (const child of kidsEl(parent)) {
      const tag = child.name.slice(child.name.indexOf(':') + 1);
      const name = path.join('.');
      if (tag !== 'value')
        read(child, tag === 'field' ? [...path, attr(child, 'name') ?? ''] : path);
      else if (path.length) out.set(name, [...(out.get(name) ?? []), textOf(child)]);
    }
  };
  read(parseXml(xml, 'XFDF'), []);
  return out;
}
