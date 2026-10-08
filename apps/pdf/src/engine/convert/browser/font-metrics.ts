// SPDX-License-Identifier: Apache-2.0
/**
 * Browser stand-in for @gladoffice/font-metrics inside the pdf2docx engine, which
 * reads system font files on desktop. A browser cannot list or read them, so
 * line fitting is skipped (advanceWidths answers null, the engine's documented
 * "cannot measure" result) and substitution assumes the core families that
 * Windows and macOS both ship, which is where the converted file is opened.
 */
const CORE_FAMILIES = new Set(
  ['Arial', 'Times New Roman', 'Courier New', 'Georgia', 'Verdana', 'Tahoma', 'Trebuchet MS'].map(
    (f) => f.toLowerCase(),
  ),
);

export interface AdvanceStyle {
  bold?: boolean;
  italic?: boolean;
}

export function advanceWidths(
  _family: string,
  _text: string,
  _sizePt: number,
  _style: AdvanceStyle = {},
): number[] | null {
  return null;
}

export function isFamilyInstalled(family: string): boolean {
  return CORE_FAMILIES.has(family.trim().toLowerCase());
}
