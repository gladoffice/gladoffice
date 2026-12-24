// SPDX-License-Identifier: Apache-2.0
/** Hand-built AcroForm with calculation / validation scripts (PDFium cannot author /AA JavaScript). */

interface ScriptFieldSpec {
  name: string;
  value?: string;
  calculate?: string;
  validate?: string;
  format?: string;
  /** Page-space rectangle [x1 y1 x2 y2]; defaults to a stacked layout. */
  rect?: [number, number, number, number];
}

const literal = (s: string) =>
  `(${s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')})`;
const js = (code: string) => `<< /S /JavaScript /JS ${literal(code)} >>`;

/** `order`: field names listed in /AcroForm /CO (omit to leave /CO out). */
export function formScriptPdf(fields: ScriptFieldSpec[], order?: string[]): Uint8Array {
  const firstField = 6;
  const refOf = (name: string) => `${firstField + fields.findIndex((f) => f.name === name)} 0 R`;
  const fieldRefs = fields.map((_, i) => `${firstField + i} 0 R`).join(' ');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R /AcroForm 4 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << >> /Annots [${fieldRefs}] >>`,
    `<< /Fields [${fieldRefs}]${order ? ` /CO [${order.map(refOf).join(' ')}]` : ''} /DA (/Helv 0 Tf 0 g) /DR << /Font << /Helv 5 0 R >> >> >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    ...fields.map((f, i) => {
      const rect = f.rect ?? [72, 760 - i * 40, 272, 784 - i * 40];
      const aa = [
        f.calculate ? `/C ${js(f.calculate)}` : '',
        f.validate ? `/V ${js(f.validate)}` : '',
        f.format ? `/F ${js(f.format)}` : '',
      ]
        .filter(Boolean)
        .join(' ');
      return `<< /Type /Annot /Subtype /Widget /FT /Tx /T ${literal(f.name)} /V ${literal(f.value ?? '')} /Rect [${rect.join(' ')}] /P 3 0 R /F 4 /DA (/Helv 12 Tf 0 g)${aa ? ` /AA << ${aa} >>` : ''} >>`;
    }),
  ];
  let out = '%PDF-1.7\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array([...out].map((c) => c.charCodeAt(0)));
}

export const SAMPLE_FIELDS: ScriptFieldSpec[] = [
  { name: 'a', value: '2' },
  { name: 'b', value: '3' },
  { name: 'total', calculate: 'AFSimple_Calculate("SUM", new Array ("a", "b"));' },
  { name: 'double', calculate: 'event.value = this.getField("total").value * 2;' },
  { name: 'age', validate: 'AFRange_Validate(true, 0, true, 120);' },
];
