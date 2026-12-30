// SPDX-License-Identifier: Apache-2.0

// a comment, CDATA section, declaration or instruction is matched first, so its text is left alone;
// one that never ends takes the rest of the text, or a damaged part would be searched again and again
const MARKUP =
  /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<[?!][^>]*|<[^\s!?/<>"'][^<>"']*(?:(?:"[^"]*"|'[^']*')[^<>"']*)+>/g
const ATTRIBUTE = /(\s[\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
const OTHER_SPELLING = /=\s*'|\s=\s*"|=\s+"/

/**
 * A part's XML with every attribute written `name="value"`. XML also allows single quotes and
 * spaces around the sign; the engine's patterns look for the first form only, and a patch that
 * misses an attribute writes it a second time, which is not well-formed.
 */
export function plainAttributes(xml: string): string {
  if (!OTHER_SPELLING.test(xml)) return xml
  return xml.replace(MARKUP, (tag) =>
    tag.startsWith('<!') || tag.startsWith('<?')
      ? tag
      : tag.replace(
          ATTRIBUTE,
          (_all, name: string, double?: string, single?: string) =>
            `${name}="${double ?? single!.replace(/"/g, '&quot;')}"`,
        ),
  )
}
