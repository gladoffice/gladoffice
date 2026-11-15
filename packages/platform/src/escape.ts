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

/** `&`, `<`, `>`, `"` and `'` as character references. */
export const escapeMarkup = (text: string | number): string =>
  String(text).replace(/[&<>"']/g, (char) => ENTITIES[char]!)
