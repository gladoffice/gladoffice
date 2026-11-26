// SPDX-License-Identifier: Apache-2.0
/**
 * Inline equations copied within GladOffice (docs/spec/docs-native-clipboard.md). Pasted
 * HTML never supplies an equation's OMML, because it saves verbatim into the document
 * XML. So a copy tags each equation with a random token and keeps its data in this
 * tab's sessionStorage, which every same-origin editor frame of the tab shares and only
 * our own code writes. A paste restores an equation only from a token of the latest copy.
 */
import { inlineMathLatex } from './equation'
import { Fragment, Slice, type Node as PmNode } from '@tiptap/pm/model'

const KEY = 'gladoffice-math-clipboard'
const TOKEN = /^[0-9a-f]{32}$/

interface HeldMath {
  omml: string
  latex: string | null
  text: string
}
type Held = Record<string, HeldMath>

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

/** The equation a pasted element names by a token of the latest copy, or null. */
export function heldMath(el: HTMLElement): HeldMath | null {
  const id = el.getAttribute('data-math-clip')
  if (!id || !TOKEN.test(id)) return null
  const entry = load()[id]
  return entry && typeof entry.omml === 'string' ? entry : null
}

function mapNodes(fragment: Fragment, fn: (node: PmNode) => PmNode): Fragment {
  const out: PmNode[] = []
  fragment.forEach((node) =>
    out.push(fn(node.content.size ? node.copy(mapNodes(node.content, fn)) : node)),
  )
  return Fragment.from(out)
}

/** transformCopied: tag the copied equations and keep their data for a paste. */
export function tagCopiedMath(slice: Slice): Slice {
  const held: Held = {}
  const content = mapNodes(slice.content, (node) => {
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
