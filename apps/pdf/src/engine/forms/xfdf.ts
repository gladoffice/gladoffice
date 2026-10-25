// SPDX-License-Identifier: Apache-2.0
/** XFDF import/export of form field values. */
import type { PdfDocument } from '../pdfium/document';
import { allFields, FIELD, setFieldValue } from '../pdfium/forms';

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function exportXfdf(doc: PdfDocument, fileName = ''): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<xfdf xmlns="http://ns.adobe.com/xfdf/" xml:space="preserve">',
  ];
  if (fileName) lines.push(`  <f href="${esc(fileName)}"/>`);
  lines.push('  <fields>');
  const seen = new Set<string>();
  for (const { field } of allFields(doc)) {
    if (
      field.type === FIELD.PUSHBUTTON ||
      field.type === FIELD.SIGNATURE ||
      !field.name ||
      seen.has(field.name)
    )
      continue;
    seen.add(field.name);
    let value: string;
    if (field.type === FIELD.CHECKBOX || field.type === FIELD.RADIOBUTTON)
      value = field.checked ? field.exportValue || 'Yes' : 'Off';
    else value = field.value;
    lines.push(`    <field name="${esc(field.name)}">`);
    for (const v of field.type === FIELD.LISTBOX ? value.split('\n').filter(Boolean) : [value]) {
      lines.push(`      <value>${esc(v)}</value>`);
    }
    lines.push('    </field>');
  }
  lines.push('  </fields>', '</xfdf>');
  return lines.join('\n');
}

export interface XfdfImportResult {
  applied: number;
  missing: string[];
}

/** Parse XFDF (or FDF-like XML) and set matching field values by name. */
export function importXfdf(doc: PdfDocument, xml: string): XfdfImportResult {
  const values = parseXfdfValues(xml);
  const fields = allFields(doc);
  const result: XfdfImportResult = { applied: 0, missing: [] };
  for (const [name, vals] of values) {
    const matches = fields.filter((f) => f.field.name === name);
    if (!matches.length) {
      result.missing.push(name);
      continue;
    }
    for (const { pageIndex, field } of matches) {
      const first = vals[0] ?? '';
      if (field.type === FIELD.CHECKBOX || field.type === FIELD.RADIOBUTTON) {
        const on = field.exportValue || 'Yes';
        setFieldValue(
          doc,
          pageIndex,
          field.index,
          first === on || (first !== 'Off' && field.type === FIELD.CHECKBOX && first !== ''),
        );
      } else if (field.type === FIELD.LISTBOX) {
        setFieldValue(doc, pageIndex, field.index, vals);
      } else if (field.type !== FIELD.PUSHBUTTON && field.type !== FIELD.SIGNATURE) {
        setFieldValue(doc, pageIndex, field.index, first);
      }
      result.applied++;
    }
  }
  return result;
}

/** Minimal XFDF reader (no DOMParser dependency so it runs in Node too). */
export function parseXfdfValues(xml: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const unesc = (s: string) =>
    s
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  // Nested <field name="a"><field name="b">…</field></field> forms "a.b".
  const stack: string[] = [];
  const re = /<field\s+name="([^"]*)"\s*\/?>|<\/field>|<value>([\s\S]*?)<\/value>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    if (m[0].startsWith('<field')) {
      if (m[0].endsWith('/>')) continue;
      stack.push(unesc(m[1]!));
    } else if (m[0] === '</field>') {
      stack.pop();
    } else if (stack.length) {
      const name = stack.join('.');
      const list = out.get(name) ?? [];
      list.push(unesc(m[2] ?? ''));
      out.set(name, list);
    }
  }
  return out;
}
