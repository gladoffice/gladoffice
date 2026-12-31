// SPDX-License-Identifier: Apache-2.0
import { DEFAULT_FONT_EMBED_SETTING, type FontEmbedState } from '@gladoffice/platform/font-embed';

/** The 14 standard PDF fonts: a run in one of them draws in it, nothing is replaced. */
const STANDARD =
  /^(helvetica|times(-roman)?|courier|symbol|zapfdingbats)(-(bold|oblique|italic|boldoblique|bolditalic))?$/i;

/**
 * The families the user's new or restyled text asked for but the editor could not embed,
 * for the shell's Save As question (docs/spec/font-embedding.md, 10). Such a run keeps its
 * family in a `base14:` id and draws in a standard font; text the PDF already had keeps
 * its embedded face and is never listed.
 */
export function pdfFontState(
  pages: readonly { runs: readonly { fontId: string }[] }[],
): FontEmbedState {
  const families = new Set<string>();
  for (const page of pages)
    for (const run of page.runs) {
      const family = /^base14:(.+)$/.exec(run.fontId)?.[1]?.trim();
      if (family && !STANDARD.test(family)) families.add(family);
    }
  return {
    rows: [...families].map((family) => ({
      family,
      status: 'missing',
      selectable: false,
      checked: false,
      star: false,
      styles: [],
    })),
    setting: { ...DEFAULT_FONT_EMBED_SETTING },
  };
}

/**
 * Whether the user's picture export goes on: true at once when no new text fell back to a
 * standard font, else the answer to the list (font-embedding.md, 10). A check that fails
 * never stops the export.
 */
export async function confirmReplacedPdfFonts(
  pages: readonly { runs: readonly { fontId: string }[] }[],
  ask: (fonts: string, families: string[]) => Promise<boolean>,
  similar: string,
): Promise<boolean> {
  let fonts: string;
  let families: string[];
  try {
    const { replacedFonts, replacedFontsList } = await import('@gladoffice/fonts/substitution');
    const replaced = replacedFonts(pdfFontState(pages).rows);
    fonts = replacedFontsList(replaced, similar);
    families = replaced.map((font) => font.family);
  } catch {
    return true;
  }
  return !fonts || ask(fonts, families);
}
