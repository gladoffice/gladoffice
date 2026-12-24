// SPDX-License-Identifier: Apache-2.0
/**
 * The text of a visible signature box in any script (docs/spec/pdf-digital-signatures.md,
 * Signing): WinAnsi Helvetica where it draws the line, else the editor's fallback fonts.
 */
import { EmbeddedText, HELVETICA, prepareText } from '../fonts/embedded-text';
import { FallbackFontError } from '../fonts/fallback';
import type { RevisionObject } from '../text/pdfdoc/revision';

function literal(text: string): string {
  // the fallback fonts are never asked for spaces (an ideographic one in a Japanese name)
  const drawn = text.replace(/\s/g, ' ').replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
  return `(${drawn.replace(/[\\()]/g, (c) => '\\' + c)})`;
}

interface AppearanceText {
  /** Each starts with its own Tf: a line may switch fonts. */
  lines: string[];
  fonts: string;
  objects: RevisionObject[];
}

export async function appearanceText(
  lines: string[],
  /** As the content writes it, so a line's Tf matches the leading set from it. */
  size: string,
  helvetica: number,
  allocate: () => number,
): Promise<AppearanceText> {
  const helv = (text: string) => `/Helv ${size} Tf ${literal(text)} Tj`;
  const objects: RevisionObject[] = [];
  const text = new EmbeddedText(helv);
  const others = lines.filter((line) => !HELVETICA.test(line)).join('');
  if (others)
    try {
      await prepareText(others);
    } catch (error) {
      // characters no font has show as `?`; a font that cannot be downloaded stops signing
      if (!(error instanceof FallbackFontError && error.reason === 'coverage')) throw error;
    }
  const shown = lines.map((line) =>
    HELVETICA.test(line) ? helv(line) : text.line(line.normalize()).show(size),
  );
  return {
    lines: shown,
    fonts: `/Helv ${helvetica} 0 R ${await text.fonts(allocate, objects)}`,
    objects,
  };
}
