// SPDX-License-Identifier: Apache-2.0
// The element that ties a conditional format to its part in the extension list
// (docs/spec/editors/spreadsheet.md, Rules of the file). The reader takes it by its local name;
// some programs declare the namespace on it, so it may have attributes and any prefix.
export const LINKED_ID = String.raw`<(?:[\w.-]+:)?id(?:\s[^>]*)?(?<!/)>`

/** The ids in the text of a rule or of a section of rules. */
export const linkedIds = (text: string): string[] =>
  [...text.matchAll(new RegExp(`${LINKED_ID}([^<]*)<`, 'g'))]
    .map(([, id]) => id!.trim())
    .filter((id) => id !== '')
