// SPDX-License-Identifier: Apache-2.0
// The tracked changes the editor does not list (docs-word-fidelity.md, 10): every opened file is
// asked for them; settling them (settle-elsewhere.ts) loads on use.
import { countChanges, settleInBody, type ParsedDocFull } from '@gladoffice/docx-engine'
import type { Node } from '@tiptap/pm/model'

export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** the paragraphs held as a whole, as one with a list form field or a caption, that the file settles:
 *  not one whose text was changed in `doc` since, which would lose the change or bring it back */
export function heldWhole({ blocks }: ParsedDocFull, doc?: Node): ReadonlySet<string> {
  const held = blocks.filter(({ type }) => type === 'passthrough')
  const whole = new Set(held.map(({ originalXml }) => originalXml ?? ''))
  const live = new Map(doc?.children.map(({ attrs }) => [attrs.docxIndex, attrs.fieldDisplay]))
  for (const { docxIndex, originalXml, fieldDisplay } of held)
    if (!same(live.get(docxIndex) ?? fieldDisplay, fieldDisplay)) whole.delete(originalXml ?? '')
  return whole
}

/** how many changes the source holds that the editor does not list, by place */
export function changesElsewhere(parsed: ParsedDocFull) {
  const { documentXml } = parsed.internal
  const all = countChanges(documentXml)
  const rest = all && countChanges(settleInBody(documentXml, 'accept', '', heldWhole(parsed)))
  const body = all - rest
  return Object.entries({ ...parsed.changesOutsideBody, ...(body && { body }) })
}

export const holdsElsewhere = (parsed: ParsedDocFull) => changesElsewhere(parsed).length > 0
