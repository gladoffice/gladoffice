// SPDX-License-Identifier: Apache-2.0
/** The document's sections, read from its text (docs-insert-ui.md, Place). */
import {
  firstElement,
  injectIntoSectPr,
  sectionFromSectPr,
  type HeaderFooter,
  type ParsedDoc,
  type SectionInfo,
} from '@gladoffice/docx-engine'
import type { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { effectiveHfRefs, type SectionHfRefs } from '../pagination-hf'
import type { HfStrips } from './hf-sections'
import { insertBlock } from './place'

/** what a new break holds beside the page setup of the part before it (`docProtected.cut`) */
export interface SectionCut {
  /** how the part after it starts */
  next?: SectionInfo['startType']
  /** the headers and footers of the part before it, once told apart from those of the part after
   *  it, by `header`, `footer:first`…; null: linked to the section before */
  strips?: Record<string, HeaderFooter | null>
}

/** a section, and the strips its new break holds */
export type TextSection = SectionInfo & Pick<SectionCut, 'strips'>

export interface SectionInText {
  /** `lastBlockIndex` names it: the docxIndex of a break in the opened file, -1, -2… for the
   *  new ones in the order of the text, so true for this state of the document only */
  info: TextSection
  /** its blocks' places in the text, the break's own included */
  first: number
  last: number
  /** how it starts, when the new break before it says so and its own properties differ */
  start?: SectionInfo['startType']
  restoredRefs?: boolean
}

/** its headers and footers are those of the part after it (hf-sections.ts), whatever it names */
const sectPrOf = (xml: string) =>
  firstElement(xml, 'w:sectPr').replace(
    /<w:(header|footer)Reference\b[^>]*?(\/>|>\s*<\/w:\1Reference>)/g,
    '',
  )
/** a new break's section by its paragraph: typing leaves the node, so the list stays the same */
const read = new WeakMap<PmNode, SectionInfo>()

/**
 * A section ends at its break. The opened file's (`saved`) are there while the block the save
 * writes them in is; a `docProtected` with a w:sectPr of its own, or pasted as a second one, is
 * a new break. The last section is always there. `deleted`: the breaks a tracked deletion hides;
 * `opening`: the text is still coming in, so the breaks that are missing follow it.
 */
export function sectionsInText(
  doc: PmNode,
  saved: readonly SectionInfo[],
  file?: Pick<ParsedDoc, 'gutterAtTop' | 'paper'>,
  deleted?: ReadonlySet<number>,
  opening = false,
): SectionInText[] {
  const breaks = new Map(saved.slice(0, -1).map((info) => [info.lastBlockIndex, info]))
  // as the save plan has it: of a split paragraph's halves the last with the mark ends the section
  const holders = new Map<number, number>()
  doc.children.forEach(({ attrs }, i) => {
    if (breaks.has(attrs.docxIndex) && (attrs.sectionBreak || !holders.has(attrs.docxIndex)))
      holders.set(attrs.docxIndex, i)
  })
  const out: SectionInText[] = []
  let first = 0
  let made = 0
  let next: SectionCut['next'] | undefined
  const end = (own: TextSection, last: number) => {
    const start = next === own.startType ? undefined : next
    const info = start ? { ...own, startType: start } : own
    out.push({ info, first, last, ...(start ? { start } : {}) })
    first = last + 1
    next = undefined
  }
  doc.children.forEach((node, i) => {
    const { docxIndex, copyOf, genXml, cut } = node.attrs
    const isBlock = node.type.name === 'docProtected'
    const from = docxIndex ?? (isBlock ? copyOf : null)
    const opened = breaks.get(from)
    // a break cut and pasted is the opened file's still
    if (opened && !holders.has(from)) holders.set(from, i)
    if (opened && holders.get(from) === i) {
      if (!deleted?.has(from)) end(opened, i)
      return
    }
    const xml = opened?.sectPrXml ?? (from == null ? genXml : null)
    if (!isBlock || !xml?.includes('<w:sectPr')) return
    if (!read.has(node)) read.set(node, sectionFromSectPr(sectPrOf(xml), 0, 0, file))
    const strips = cut?.strips && { strips: cut.strips }
    end({ ...read.get(node)!, lastBlockIndex: --made, pendingBreak: true, ...strips }, i)
    next = cut?.next
  })
  const last = Math.max(doc.childCount - 1, first)
  if (opening) for (const [at, info] of breaks) if (!holders.has(at)) end(info, last)
  if (saved.length) end(saved.at(-1)!, last)
  // A moved break can change both its own predecessor and the one left behind.
  const ends = out.filter(({ info }) => !info.pendingBreak)
  if (
    ends.length === saved.length &&
    ends.every(({ info }, i) => info.lastBlockIndex === saved[i].lastBlockIndex)
  )
    return out
  const refs = effectiveHfRefs([...saved])
  const original = new Map(saved.map((info, i) => [info.lastBlockIndex, refs[i]]))
  let previous: SectionHfRefs | undefined
  for (const section of ends) {
    const info = section.info
    const wanted = original.get(info.lastBlockIndex)!
    let tags = ''
    for (const kind of ['header', 'footer'] as const) {
      const key = `${kind}Refs` as const
      for (const variant of ['default', 'first', 'even'] as const) {
        const id = wanted[kind][variant]
        if (!id || info[key][variant] || previous?.[kind][variant] === id) continue
        tags += `<w:${kind}Reference w:type="${variant}" r:id="${id}"/>`
        section.info = { ...section.info, [key]: { ...section.info[key], [variant]: id } }
      }
    }
    if (tags) {
      section.restoredRefs = true
      section.info.sectPrXml = injectIntoSectPr(info.sectPrXml, tags)
    }
    previous = wanted
  }
  return out
}

/** the index of the section that holds the block at a place in the text */
export function sectionAt(list: readonly SectionInText[], place: number): number {
  const i = list.findIndex(({ last }) => place <= last)
  return i >= 0 ? i : Math.max(list.length - 1, 0)
}

const breakXml = (sectPrXml: string) => `<w:p><w:pPr>${sectPrXml}</w:pPr></w:p>`
const posAt = (doc: PmNode, place: number) =>
  doc.children.slice(0, place).reduce((at, node) => at + node.nodeSize, 0)

/** writes the properties of a new break's section into its paragraph */
export function setNewBreak(editor: Editor, { last }: SectionInText, sectPrXml: string): void {
  const { state, view } = editor
  const attrs = { ...state.doc.child(last).attrs, copyOf: null, genXml: breakXml(sectPrXml) }
  view.dispatch(state.tr.setNodeMarkup(posAt(state.doc, last), undefined, attrs))
}

/** writes the strips of the new breaks into them, and gives the rest, for the stores */
export function storeStrips(
  editor: Editor,
  list: readonly SectionInText[],
  { edits, links }: HfStrips,
): HfStrips {
  const { state, view } = editor
  const tr = state.tr
  for (const { info, last } of list) {
    if (!info.pendingBreak) continue
    const prefix = `${info.lastBlockIndex}:`
    const strips: NonNullable<SectionCut['strips']> = {}
    for (const key of [...Object.keys(edits), ...Object.keys(links)])
      if (key.startsWith(prefix)) strips[key.slice(prefix.length)] = edits[key] ?? null
    const slots = Object.keys({ ...info.strips, ...strips })
    if (slots.every((slot) => strips[slot] === info.strips?.[slot])) continue
    const cut = { ...state.doc.child(last).attrs.cut, strips }
    tr.setNodeAttribute(posAt(state.doc, last), 'cut', cut)
  }
  if (tr.docChanged) view.dispatch(tr)
  const rest = <T>(strips: Record<string, T>) =>
    Object.fromEntries(Object.entries(strips).filter(([key]) => !key.startsWith('-')))
  return { edits: rest(edits), links: rest(links) }
}

/**
 * Cuts the section in two with a new break after a block (-1: before the first), or where the
 * selection ends. The part before it takes the section's properties, as `xmlOf` gives them.
 */
export function insertNewBreak(
  editor: Editor,
  list: readonly SectionInText[],
  xmlOf: (section: SectionInText) => string,
  next: SectionCut['next'],
  after?: number,
): boolean {
  const { doc, selection } = editor.state
  const section = list[sectionAt(list, after === undefined ? selection.$to.index(0) : after + 1)]
  if (!section) return false
  const attrs = {
    blockType: 'passthrough',
    label: 'Section break paragraph',
    previewText: '',
    genXml: breakXml(sectPrOf(xmlOf(section))),
    cut: { next },
  }
  const content = { type: 'docProtected', attrs }
  if (after === undefined) return insertBlock(editor, content) !== null
  const at = posAt(doc, after + 1)
  return editor.commands.insertContentAt(at, content, { updateSelection: false })
}
