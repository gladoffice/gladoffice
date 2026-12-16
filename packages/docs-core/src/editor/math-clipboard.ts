// SPDX-License-Identifier: Apache-2.0
/**
 * Inline equations and fields copied within GladOffice (docs/spec/docs-native-clipboard.md).
 * Pasted HTML never supplies an equation's OMML or a field's instruction and code, because
 * they save verbatim into the document XML. So a copy tags each equation and field with a
 * random token and keeps its data in this tab's sessionStorage, which every same-origin
 * editor frame of the tab shares and only our own code writes. A paste restores them only
 * from a token of the latest copy.
 */
import { inlineMathLatex } from './equation'
import { Fragment, Slice, type Mark, type Node as PmNode } from '@tiptap/pm/model'

const KEY = 'gladoffice-math-clipboard'
const TOKEN = /^[0-9a-f]{32}$/

interface HeldMath {
  omml: string
  latex: string | null
  text: string
}
/** An `instrField` mark's saved attributes; fieldId and fieldPart stay with the source. */
interface HeldField {
  field: { instr: string; beginXml: unknown; dirty: unknown; code: unknown; simple: unknown }
}
type Held = Record<string, HeldMath | HeldField>

/** Where sessionStorage is blocked, a copy and a paste in the same frame still work. */
let memory: Held = {}

function save(held: Held): void {
  memory = held
  try {
    sessionStorage.setItem(KEY, JSON.stringify(held))
  } catch {
    /* blocked storage: this frame's memory only */
  }
}

function load(): Held {
  try {
    const raw = sessionStorage.getItem(KEY)
    if (raw) return JSON.parse(raw) as Held
  } catch {
    /* blocked storage: this frame's memory only */
  }
  return memory
}

const token = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')

function heldEntry(el: HTMLElement, attribute: string): HeldMath | HeldField | null {
  const id = el.getAttribute(attribute)
  if (!id || !TOKEN.test(id)) return null
  return load()[id] ?? null
}

/** The equation a pasted element names by a token of the latest copy, or null. */
export function heldMath(el: HTMLElement): HeldMath | null {
  const entry = heldEntry(el, 'data-math-clip')
  return entry && 'omml' in entry && typeof entry.omml === 'string' ? entry : null
}

/** The field attributes a pasted element names by a token of the latest copy, or null. */
export function heldField(el: HTMLElement): HeldField['field'] | null {
  const entry = heldEntry(el, 'data-field-clip')
  return entry && 'field' in entry && typeof entry.field?.instr === 'string' ? entry.field : null
}

function mapNodes(fragment: Fragment, fn: (node: PmNode) => PmNode): Fragment {
  const out: PmNode[] = []
  fragment.forEach((node) =>
    out.push(fn(node.content.size ? node.copy(mapNodes(node.content, fn)) : node)),
  )
  return Fragment.from(out)
}

/** transformCopied: tag the copied equations and fields and keep their data for a paste. */
export function tagCopied(slice: Slice): Slice {
  const held: Held = {}
  // one token per field mark, so a field's runs stay one span and one field
  const fieldClips: Array<[Mark, Mark]> = []
  const clipField = (mark: Mark): Mark => {
    const known = fieldClips.find(([source]) => source.eq(mark))
    if (known) return known[1]
    const id = token()
    const { instr, beginXml, dirty, code, simple } = mark.attrs
    held[id] = { field: { instr: String(instr), beginXml, dirty, code, simple } }
    // a copy is a field of its own, also when a drag inserts this slice itself: without the
    // source's id the save gives it one (zotero-fields.ts)
    const tagged = mark.type.create({ ...mark.attrs, fieldId: null, fieldPart: null, clip: id })
    fieldClips.push([mark, tagged])
    return tagged
  }
  const content = mapNodes(slice.content, (node) => {
    if (node.isText) {
      if (!node.marks.some((mark) => mark.type.name === 'instrField' && mark.attrs.instr))
        return node
      const marks = node.marks.map((mark) =>
        mark.type.name === 'instrField' && mark.attrs.instr ? clipField(mark) : mark,
      )
      return node.mark(marks)
    }
    if (node.type.name !== 'docInlineMath' || !node.attrs.omml) return node
    const id = token()
    held[id] = {
      omml: String(node.attrs.omml),
      latex: inlineMathLatex(node.attrs),
      text: String(node.attrs.text ?? ''),
    }
    return node.type.create({ ...node.attrs, clip: id }, null, node.marks)
  })
  if (!Object.keys(held).length) return slice
  save(held)
  return new Slice(content, slice.openStart, slice.openEnd)
}
