// SPDX-License-Identifier: Apache-2.0

// a comment, CDATA section, declaration or instruction is matched first, so its text is left alone;
// one that never ends takes the rest of the text, or a damaged part would be searched again and again
const MARKUP =
  /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<[?!][^>]*|<[^\s!?/<>"'][^<>"']*(?:(?:"[^"]*"|'[^']*')[^<>"']*)+>/g
const ATTRIBUTE = /(\s[\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
const OTHER_SPELLING = /=\s*'|\s=\s*"|=\s+"/

/** The presentation's slide entries as `<p:sldId …/>`, the one form the engine's patterns look for. */
export const shortSlideIds = (xml: string): string =>
  xml.replace(/<(p(?:14)?:sldId)(\s[^<>]*)>\s*<\/\1>/g, '<$1$2/>')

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

/**
 * A changed slide, layout, master or presentation part whose root declares the prefix `r` when the part uses it:
 * other programs leave it out where they need none, and the pictures, sounds and bullets an edit
 * adds are written with it.
 */
export function withRelationshipPrefix(xml: string): string {
  const root = /<p:\w+(?=[\s>])(?:"[^"]*"|'[^']*'|[^"'>])*>/.exec(xml)
  if (!root || /\sxmlns:r\s*=/.test(root[0]) || !/\sr:\w+\s*=/.test(xml)) return xml
  const at = root.index + root[0].match(/^<p:\w+/)![0].length
  const declared = ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
  return xml.slice(0, at) + declared + xml.slice(at)
}
