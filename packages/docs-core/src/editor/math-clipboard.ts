// SPDX-License-Identifier: Apache-2.0
/**
 * What Docs copies and pastes back (docs/spec/docs-native-clipboard.md): inline equations and
 * fields into any document, and a whole copy into the document it came from.
 * Pasted HTML never supplies an equation's OMML or a field's instruction and code, because
 * they save verbatim into the document XML. So a copy tags each equation and field with a
 * random token and keeps its data in this tab's sessionStorage, which every same-origin
 * editor frame of the tab shares and only our own code writes. A paste restores them only
 * from a token of the latest copy.
 */
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { keptRun } from './convert/run-kept'
import { inlineMathLatex } from './equation'
import { joinDeletedMarks } from './revision-fields'
import { getText, getTextSerializersFromSchema } from '@tiptap/core'
import { DOMSerializer, Fragment, Slice, type Mark, type Node as PmNode } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'

const KEY = 'gladoffice-math-clipboard'
const TOKEN = /^[0-9a-f]{32}$/

interface HeldMath {
  omml: string
  latex: string | null
  text: string
}
/** An `instrField` mark's saved attributes; fieldId and fieldPart stay with the source. */
interface HeldField {
  field: Record<'beginXml' | 'dirty' | 'code' | 'simple' | 'kept', unknown> & { instr: string }
}
/** A field without a result: its node's `kept` data. */
interface HeldMarker {
  marker: Record<string, unknown>
}
type Held = Record<string, HeldMath | HeldField | HeldMarker>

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

function heldEntry(el: HTMLElement, attribute: string): Held[string] | null {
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

/** The data of a field without a result a pasted element names, or null. */
export function heldMarker(el: HTMLElement): HeldMarker['marker'] | null {
  const entry = heldEntry(el, 'data-marker-clip')
  return entry && 'marker' in entry ? entry.marker : null
}

/** `fn` gives null for a node to leave out; `join` what is left of the nodes beside one another. */
export function mapNodes(
  fragment: Fragment,
  fn: (node: PmNode) => PmNode | null,
  join = (nodes: PmNode[]) => nodes,
): Fragment {
  const out: PmNode[] = []
  fragment.forEach((node) => {
    const mapped = fn(node.content.size ? node.copy(mapNodes(node.content, fn, join)) : node)
    if (mapped) out.push(mapped)
  })
  return Fragment.from(join(out))
}

/** What other programs get of a copy: no text or block that is marked as deleted. */
const withoutDeleted = (fragment: Fragment) =>
  mapNodes(
    fragment,
    (node) => {
      const { blockRevision, rowRevision } = node.attrs
      const deleted =
        node.marks.some((mark) => mark.type.name === 'del') ||
        blockRevision?.kind === 'del' ||
        rowRevision?.kind === 'del' ||
        (node.type.spec.tableRole === 'table' && !node.childCount)
      return deleted ? null : node
    },
    (nodes) =>
      joinDeletedMarks(
        nodes,
        (node) => !node.childCount,
        (first, next) => next.copy(first.content.append(next.content)),
      ),
  )

/** clipboardTextSerializer: '' leaves a copy without deletions to Tiptap's own. */
export function copiedText({ content }: Slice, view: EditorView): string {
  const left = withoutDeleted(content)
  if (left.eq(content)) return ''
  const { schema } = view.state
  return getText(schema.topNodeType.create(null, left), {
    textSerializers: getTextSerializersFromSchema(schema),
  })
}

/** transformCopied: tag the copied equations and fields and keep their data for a paste, and
 * the slice itself for a paste into this document. A drag is no copy. */
export function tagCopied(slice: Slice, view: EditorView): Slice {
  const tagged = tagFragments(slice)
  copying = null
  if (window.event?.type === 'dragstart') return tagged
  copying = { id: token(), slice: tagged, text: '' }
  copies.set(view, copying)
  return tagged
}

function tagFragments(slice: Slice): Slice {
  const held: Held = {}
  // one token per field mark, so a field's runs stay one span and one field
  const fieldClips: Array<[Mark, Mark]> = []
  const clipField = (mark: Mark): Mark => {
    const known = fieldClips.find(([source]) => source.eq(mark))
    if (known) return known[1]
    const id = token()
    const { instr, beginXml, dirty, code, simple, kept } = mark.attrs
    held[id] = { field: { instr: String(instr), beginXml, dirty, code, simple, kept } }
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
    const id = token()
    if (keptRun(node.attrs).instrField) {
      held[id] = { marker: node.attrs.kept }
      return node.type.create({ ...node.attrs, clip: id }, null, node.marks)
    }
    if (node.type.name !== 'docInlineMath' || !node.attrs.omml) return node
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

/** Each editor's latest copy, for a paste into the same document; `text` is its HTML's. */
interface Copy {
  id: string
  slice: Slice
  text: string
}
const copies = new WeakMap<EditorView, Copy>()
let copying: Copy | null = null
let pasted: (Pick<Copy, 'id' | 'text'> & { view: EditorView }) | null = null
const bareText = (dom: Node) => (dom.textContent ?? '').replace(/\s+/g, '')

/** Another document opened in this editor. */
export const forgetCopy = (view: EditorView) => copies.delete(view)

/**
 * What the editor draws of its own (not-exported.ts) goes to no other program. A node it stands
 * for stays, empty, for a paste to read; so does what stands in for a drawing only the page has.
 */
function dropOwnDrawing(dom: DocumentFragment): void {
  for (const el of dom.querySelectorAll('[data-not-exported]')) {
    el.removeAttribute('data-not-exported')
    if (el.matches('[data-doc-protected], [data-xe-term]')) el.replaceChildren()
    else if (!el.matches('.doc-formula, .doc-chart-data')) el.remove()
  }
}

/** clipboardSerializer: names the copy on the copied HTML, by its token only. */
export function copySerializer(base: DOMSerializer): DOMSerializer {
  const named = new DOMSerializer(base.nodes, base.marks)
  named.serializeFragment = (fragment, options, target) => {
    // a target is a node inside the copy
    if (target) return base.serializeFragment(fragment, options, target)
    const dom = base.serializeFragment(withoutDeleted(fragment), options) as DocumentFragment
    dropOwnDrawing(dom)
    if (!copying) return dom
    ;(dom.firstChild as Element | null)?.setAttribute?.('data-docs-clip', copying.id)
    copying.text = bareText(dom)
    return dom
  }
  return named
}

/** transformPastedHTML: which copy this HTML names, and the editor it is pasted in. */
export function notePastedCopy(html: string, view: EditorView): void {
  const id = /\bdata-docs-clip="([0-9a-f]{32})"/.exec(html)?.[1]
  const body = id && new DOMParser().parseFromString(trustedHtml(html), 'text/html').body
  pasted = body ? { id, text: bareText(body), view } : null
}

/** The editor's own latest copy when the pasted HTML names it and still has its text. */
export function namedCopy(view: EditorView): Slice | null {
  const copy = copies.get(view)
  const named = pasted
  pasted = null
  return copy && named?.view === view && copy.id === named.id && copy.text === named.text
    ? copy.slice
    : null
}
