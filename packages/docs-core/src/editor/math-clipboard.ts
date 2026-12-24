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
import { joinDeletedMarks } from './revision-fields'
import { getText, getTextSerializersFromSchema } from '@tiptap/core'
import { DOMSerializer, Fragment, Slice, type Mark, type Node as PmNode } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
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

/** `fn` gives null for a node to leave out; `join` what is left of the nodes beside one another. */
function mapNodes(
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
let pasted: (Pick<Copy, 'id' | 'text'> & { view: EditorView }) | null = null
const bareText = (dom: Node) => (dom.textContent ?? '').replace(/\s+/g, '')

/** Another document opened in this editor. */
export const forgetCopy = (view: EditorView) => copies.delete(view)

/** clipboardSerializer: names the copy on the copied HTML, by its token only. */
export function copySerializer(base: DOMSerializer): DOMSerializer {
  const named = new DOMSerializer(base.nodes, base.marks)
  named.serializeFragment = (fragment, options, target) => {
    // a target is a node inside the copy
    if (target) return base.serializeFragment(fragment, options, target)
    const dom = base.serializeFragment(withoutDeleted(fragment), options)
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

type WithBody = 'footnote' | 'endnote' | 'comment'
type Named = WithBody | 'bookmark' | 'control'
type Rename = (kind: Named, id: string) => string | null
const NO_PLACE = { docxIndex: null, cellSource: null, cellBefore: false, cellSdt: null }

/**
 * A copied node as a new one: no place in the opened file (a protected block names the block it
 * comes from), no revision ids, and its notes, comments, bookmarks and content control under
 * what `rename` gives.
 */
function renewed(node: PmNode, rename: Rename): PmNode {
  const list = (kind: Named, ids: unknown) => {
    const kept = ((ids as string[] | null) ?? []).flatMap((id) => rename(kind, id) ?? [])
    return kept.length ? kept : null
  }
  const marks = node.marks.flatMap((mark) => {
    if (mark.attrs.id) return mark.type.create({ ...mark.attrs, id: null, move: null })
    if (mark.type.name !== 'comment') return mark
    // a mark holds its ids in text order: 10 before 9
    const ids = list(
      'comment',
      String(mark.attrs.ids)
        .split(' ')
        .sort((a, b) => +a - +b),
    )
    return ids ? mark.type.create({ ids: ids.join(' ') }) : []
  })
  if (node.isText) return node.mark(marks)
  const from = node.attrs
  const noId = (revision: object | null) => revision && { ...revision, id: undefined }
  const attrs = {
    ...from,
    ...NO_PLACE,
    copyOf: from.docxIndex ?? from.copyOf,
    sdtShell:
      from.sdtShell && !from.sdtShell.includes('"group":')
        ? rename('control', from.sdtShell)
        : null,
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

const BOOKMARKS = ['bookmarks', 'hiddenBookmarks'] as const

/** The bookmarks on paragraphs that hold something. */
function filledBookmarks(content: Fragment): Set<string> {
  const names = new Set<string>()
  content.descendants((node) => {
    if (node.isTextblock && node.childCount)
      for (const key of BOOKMARKS) for (const name of node.attrs[key] ?? []) names.add(name)
  })
  return names
}

/**
 * The bookmarks a pasted copy brings follow it, as in Word: they go from the line that cutting
 * the text left empty, and, when the text joined a paragraph (`at` is in it), onto that one.
 */
export function moveBookmarks(tr: Transaction, content: Fragment, at: number): void {
  const moved = filledBookmarks(content)
  if (!moved.size) return
  for (const key of BOOKMARKS) {
    const homeless = new Set<string>(content.firstChild!.attrs[key])
    tr.doc.descendants((node, pos) => {
      const names = node.attrs[key] as string[] | null | undefined
      if (!names) return
      if (node.childCount) names.forEach((name) => homeless.delete(name))
      else if (names.some((name) => moved.has(name))) {
        const rest = names.filter((name) => !moved.has(name))
        tr.setNodeAttribute(pos, key, rest.length ? rest : null)
      }
    })
    const $at = tr.doc.resolve(at)
    if (homeless.size && $at.parent.isTextblock)
      tr.setNodeAttribute($at.before(), key, [...($at.parent.attrs[key] ?? []), ...homeless])
  }
}

/**
 * transformPasted: the editor's own latest copy when the pasted HTML names it and still has its
 * text, else null. Of what the document still holds, a note or comment gets the id `copyBody`
 * gives its copy, and a bookmark or content control stays with the original, unless the
 * bookmark's text was cut (moveBookmarks). A comment on several paragraphs needs both its ends.
 */
export function ownCopy(
  view: EditorView,
  copyBody: (kind: WithBody, id: string, rename: Rename) => string | null,
): Slice | null {
  const copy = copies.get(view)
  const named = pasted
  pasted = null
  if (!copy || named?.view !== view || copy.id !== named.id || copy.text !== named.text) return null
  const { content, openStart, openEnd } = copy.slice
  const loneEnds = new Set<string>()
  content.descendants(({ attrs }) => {
    for (const id of [...(attrs.commentStarts ?? []), ...(attrs.commentEnds ?? [])])
      if (!loneEnds.delete(id)) loneEnds.add(id)
  })
  const names = new Map<string, string | null>()
  const held = new Set<string>()
  const filled = filledBookmarks(content)
  view.state.doc.descendants((node) => {
    renewed(node, (kind, name) => {
      const cut = kind === 'bookmark' && !node.childCount && filled.has(name)
      if (!cut) held.add(kind + name)
      return name
    })
  })
  const rename: Rename = (kind, name) => {
    if (kind === 'comment' && loneEnds.has(name)) return null
    if (!held.has(kind + name)) return name
    if (kind === 'bookmark' || kind === 'control') return null
    if (!names.has(kind + name)) names.set(kind + name, copyBody(kind, name, rename))
    return names.get(kind + name)!
  }
  return new Slice(
    mapNodes(content, (node) => renewed(node, rename)),
    openStart,
    openEnd,
  )
}
