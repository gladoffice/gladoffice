// SPDX-License-Identifier: Apache-2.0
// Text for HTML, SVG and XML, as element content or a quoted attribute value: the one copy
// the editors and packages share (docs/spec/quality.md, Markup escaping has one helper).

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  // numeric, so valid in HTML and XML alike
  "'": '&#39;',
}

/**
 * `&`, `<`, `>`, `"` and `'` as character references. XML has no form for the other control
 * characters, and a file with one does not open: the page and column breaks of a PDF's text
 * become spaces, the rest go.
 */
export const escapeMarkup = (text: string | number): string =>
  String(text).replace(
    // eslint-disable-next-line no-control-regex -- the characters XML cannot hold are the subject
    /[&<>"'\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,
    (char) => ENTITIES[char] ?? (/[\v\f]/.test(char) ? ' ' : ''),
  )
