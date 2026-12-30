// SPDX-License-Identifier: Apache-2.0
// An edited comment keeps its links, but not one whose words were deleted: its address, of a person
// for an @mention, would stay in the file (docs/spec/docs-source-roundtrip.md, What was deleted is gone).

const LINK = /<w:hyperlink\b(?:(?!<\/w:hyperlink>)[\s\S])*<\/w:hyperlink>/g
/** a field with no other in it, from the run of its begin to that of its end */
const FIELD =
  /<w:r(?:\s[^>]*)?>(?:(?!<\/w:r>)[\s\S])*?\bw:fldCharType="begin"(?:(?!\bw:fldCharType="begin")[\s\S])*?\bw:fldCharType="end"[^>]*>(?:(?!<\/w:r>)[\s\S])*<\/w:r>/g

const isShown = (xml: string) => /<w:t(?:\s[^>]*)?>[^<]|<w:drawing\b/.test(xml)

export function dropEmptiedLinks(xml: string): string {
  const bare = (found: string) =>
    isShown(found) ? found : (found.match(/<w:bookmark(?:Start|End)\b[^>]*>/g) ?? []).join('')
  return xml
    .replace(LINK, (found) => bare(found))
    .replace(FIELD, (found) => (/\bHYPERLINK\b/.test(found) ? bare(found) : found))
}
