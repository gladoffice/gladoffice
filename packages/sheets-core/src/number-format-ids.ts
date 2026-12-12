// SPDX-License-Identifier: Apache-2.0
/**
 * A cell or pivot data field names its number format by id: one of Excel's built-in ids,
 * or a `<numFmt>` of `xl/styles.xml`. Shared by the CLI's sheet check and Sheets' pivot
 * reader (docs/spec/sheets-agent.md, Pivot number format).
 */

const BUILTIN_FORMATS: Record<number, string> = {
  1: '0',
  2: '0.00',
  3: '#,##0',
  4: '#,##0.00',
  5: '"$"#,##0_);("$"#,##0)',
  6: '"$"#,##0_);[Red]("$"#,##0)',
  7: '"$"#,##0.00_);("$"#,##0.00)',
  8: '"$"#,##0.00_);[Red]("$"#,##0.00)',
  9: '0%',
  10: '0.00%',
  11: '0.00E+00',
  12: '# ?/?',
  13: '# ??/??',
  14: 'm/d/yyyy',
  15: 'd-mmm-yy',
  16: 'd-mmm',
  17: 'mmm-yy',
  18: 'h:mm AM/PM',
  19: 'h:mm:ss AM/PM',
  20: 'h:mm',
  21: 'h:mm:ss',
  22: 'm/d/yyyy h:mm',
  37: '#,##0 ;(#,##0)',
  38: '#,##0 ;[Red](#,##0)',
  39: '#,##0.00;(#,##0.00)',
  40: '#,##0.00;[Red](#,##0.00)',
  41: '_(* #,##0_);_(* (#,##0);_(* "-"_);_(@_)',
  42: '_("$"* #,##0_);_("$"* (#,##0);_("$"* "-"_);_(@_)',
  43: '_(* #,##0.00_);_(* (#,##0.00);_(* "-"??_);_(@_)',
  44: '_("$"* #,##0.00_);_("$"* (#,##0.00);_("$"* "-"??_);_(@_)',
  45: 'mm:ss',
  46: '[h]:mm:ss',
  47: 'mmss.0',
  48: '##0.0E+0',
  49: '@',
}

export function builtinNumberFormat(id: number): string | undefined {
  return id === 0 ? 'General' : BUILTIN_FORMATS[id]
}

export function unescapeXml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(?:x([0-9a-fA-F]+)|(\d+));/g, (reference, hex: string | undefined, dec: string) => {
      const code = hex === undefined ? Number(dec) : parseInt(hex, 16)
      return code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)
        ? String.fromCodePoint(code)
        : reference
    })
    .replace(/&amp;/g, '&')
}

/** The `<numFmt>` entries of a styles.xml, by id. */
export function stylesNumberFormats(stylesXml: string): Map<number, string> {
  const numFmts = new Map<number, string>()
  for (const m of stylesXml.matchAll(/<numFmt\b([^>]*)\/?>/g)) {
    const id = /\bnumFmtId="(\d+)"/.exec(m[1]!)?.[1]
    const code = /\bformatCode="([^"]*)"/.exec(m[1]!)?.[1]
    if (id !== undefined && code !== undefined) numFmts.set(Number(id), unescapeXml(code))
  }
  return numFmts
}
