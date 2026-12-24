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
import { inlineMathLatex } from './equation'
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

/** Each editor's latest copy, for a paste into the same document; `text` is its HTML's. */
interface Copy {
  id: string
  slice: Slice
  text: string
}
const copies = new WeakMap<EditorView, Copy>()
let copying: Copy | null = null
let pasted: Pick<Copy, 'id' | 'text'> | null = null
const bareText = (dom: Node) => (dom.textContent ?? '').replace(/\s+/g, '')

/** Another document opened in this editor. */
export const forgetCopy = (view: EditorView) => copies.delete(view)

/** clipboardSerializer: names the copy on the copied HTML, by its token only. */
export function copySerializer(base: DOMSerializer): DOMSerializer {
  const named = new DOMSerializer(base.nodes, base.marks)
  named.serializeFragment = (fragment, options, target) => {
    const dom = base.serializeFragment(fragment, options, target)
    // a target is a node inside the copy
    if (!copying || target) return dom
    ;(dom.firstChild as Element | null)?.setAttribute?.('data-docs-clip', copying.id)
    copying.text = bareText(dom)
    return dom
  }
  return named
}

/** transformPastedHTML: which copy this HTML names. */
export function notePastedCopy(html: string): void {
  const id = /\bdata-docs-clip="([0-9a-f]{32})"/.exec(html)?.[1]
  const body = id && new DOMParser().parseFromString(trustedHtml(html), 'text/html').body
  pasted = body ? { id, text: bareText(body) } : null
}

type Named = 'footnote' | 'endnote' | 'comment' | 'bookmark'
type Rename = (kind: Named, id: string) => string | null
const NO_PLACE = { docxIndex: null, cellSource: null, cellBefore: false, cellSdt: null }

/**
 * A copied node as a new one: no place in the opened file (a protected block names the block it
 * comes from), no revision ids, and its notes, comments and bookmarks under what `rename` gives.
 */
function renewed(node: PmNode, rename: Rename): PmNode {
  const list = (kind: Named, ids: unknown) => {
    const kept = ((ids as string[] | null) ?? []).flatMap((id) => rename(kind, id) ?? [])
    return kept.length ? kept : null
  }
  const marks = node.marks.flatMap((mark) => {
    if (mark.attrs.id) return mark.type.create({ ...mark.attrs, id: null, move: null })
    if (mark.type.name !== 'comment') return mark
    const ids = list('comment', String(mark.attrs.ids).split(' '))
    return ids ? mark.type.create({ ids: ids.join(' ') }) : []
  })
  if (node.isText) return node.mark(marks)
  const from = node.attrs
  const noId = (revision: object | null) => revision && { ...revision, id: undefined }
  const attrs = {
    ...from,
    ...NO_PLACE,
    copyOf: from.docxIndex ?? from.copyOf,
    sdtShell: String(from.sdtShell).includes('"group":') ? null : from.sdtShell,
    bookmarks: list('bookmark', from.bookmarks),
    hiddenBookmarks: list('bookmark', from.hiddenBookmarks),
    commentStarts: list('comment', from.commentStarts),
    commentEnds: list('comment', from.commentEnds),
    blockRevision: noId(from.blockRevision),
    rowRevision: noId(from.rowRevision),
    pPrChange: from.pPrChange && JSON.stringify(noId(JSON.parse(from.pPrChange))),
  }
  const id = node.type.name === 'docNoteRef' && rename(from.kind, String(from.id))
  return node.type.create(id ? { ...attrs, id } : attrs, node.content, marks)
}

/**
 * transformPasted: the editor's own latest copy when the pasted HTML names it and still has its
 * text, else null. Of what the document still holds, a note or comment gets the id `copyBody`
 * gives its copy, and a bookmark stays with the original.
 */
export function ownCopy(
  view: EditorView,
  copyBody: (kind: Exclude<Named, 'bookmark'>, id: string, rename: Rename) => string | null,
): Slice | null {
  const copy = copies.get(view)
  const named = pasted
  pasted = null
  if (!copy || copy.id !== named?.id || copy.text !== named.text) return null
  const names = new Map<string, string | null>()
  const held = new Set<string>()
  view.state.doc.descendants((node) => {
    renewed(node, (kind, name) => (held.add(kind + name), name))
  })
  const rename: Rename = (kind, name) => {
    if (!held.has(kind + name)) return name
    if (!names.has(kind + name))
      names.set(kind + name, kind === 'bookmark' ? null : copyBody(kind, name, rename))
    return names.get(kind + name)!
  }
  const { content, openStart, openEnd } = copy.slice
  return new Slice(
    mapNodes(content, (node) => renewed(node, rename)),
    openStart,
    openEnd,
  )
}
