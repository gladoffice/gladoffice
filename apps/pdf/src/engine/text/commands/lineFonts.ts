// SPDX-License-Identifier: Apache-2.0
// A letter that the line already has can be written again in the font it stands in there, also
// when no other font at hand has it (docs/spec/pdf-reading-ui.md).

let fonts: number[] = [];

/** Run `edit` with the fonts of the objects its line had before it. */
export function withLineFonts<T>(own: number[], edit: () => T): T {
  const outer = fonts;
  fonts = [...new Set(own)];
  try {
    return edit();
  } finally {
    fonts = outer;
  }
}

export const lineFonts = (): readonly number[] => fonts;
