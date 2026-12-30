// SPDX-License-Identifier: Apache-2.0
/** The attributes of markup compatibility that name prefixes in their value, which a renamed
 * prefix takes with it: PowerPoint refuses a part whose mc:Ignorable names an undeclared one. */
export function renamePrefixLists(xml: string, renames: ReadonlyMap<string, string>): string {
  return xml.replace(
    /(\s(?:[\w.-]+:)?(?:Ignorable|MustUnderstand|Requires)=(["']))([^"']*)(?=\2)/g,
    (_all, head: string, _quote, list: string) =>
      head +
      list
        .split(/\s+/)
        .map((prefix) => renames.get(prefix) ?? prefix)
        .filter(Boolean)
        .join(' '),
  )
}
