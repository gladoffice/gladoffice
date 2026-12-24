// SPDX-License-Identifier: Apache-2.0
// The body blocks of a save beyond their own XML: the markup of an edited paragraph that no run
// holds, whole-block revisions in Word's form, and ids (docs/spec/docs-source-roundtrip.md,
// Writer hygiene).
import { generateParagraphXml, splitXmlChildren, type GenerateContext } from '../generate'
import { removeHfReference, type SaveBlock } from '../patch'
import { hfReferenceTags, hfReferenceType, injectIntoSectPr } from '../section'
import type { SdtShell } from '../types'
import { escapeXmlAttr } from '../xml-utils'
import {
  paragraphRevisionXml,
  readParagraphRevision,
  splitSdtShell,
  tableRevisionXml,
  type BlockRevisionMark,
} from './block-revision-xml'
import { revisionIdKeeper } from './ids'
import { lostMarkers, withMarkers } from './markers'
import { mergeParagraph } from './paragraph-merge'
import { paraIdKeeper } from './para-id'

type Element = { start: number; end: number }

/** a paragraph the editor rewrote, with what the original holds beside its runs */
export function paragraphWriter(
  documentXml: string,
  elements: readonly Element[],
  finalBlocks: readonly SaveBlock[],
  shells: ReadonlyMap<number, SdtShell>,
  ctx: GenerateContext,
): (fb: Extract<SaveBlock, { kind: 'generated' }>) => string {
  // comments some paragraph's runs write (one split by Enter goes with the runs, not twice)
  const carried = new Set(
    finalBlocks.flatMap((fb) =>
      fb.kind === 'generated' ? fb.block.runs.flatMap((r) => r.commentIds ?? []) : [],
    ),
  )
  return ({ block, docxIndex, opened }) => {
    const el = docxIndex === undefined ? undefined : elements[docxIndex]
    const whole = el ? documentXml.slice(el.start, el.end) : ''
    // a paragraph in a content control: its own markup, inside the control's shell
    const shell = docxIndex === undefined ? undefined : shells.get(docxIndex)
    const original =
      shell && whole.startsWith(shell.openXml) && whole.endsWith(shell.closeXml)
        ? whole.slice(shell.openXml.length, whole.length - shell.closeXml.length)
        : whole
    if (!/^<w:p[\s>]/.test(original)) return generateParagraphXml(block, ctx)
    // the original's bookmarks, comment markers and resultless fields keep their ids and places
    // at its ends, so one that ends in another paragraph stays paired; only a bookmark name new
    // to it is written anew
    const names = new Set([...(block.bookmarks ?? []), ...(block.hiddenBookmarks ?? [])])
    if (opened) {
      const links = new Map<string, string>()
      const now = generateParagraphXml(block, {
        ...ctx,
        allocateHyperlinkRel: (href) => {
          const id = ctx.allocateHyperlinkRel(href)
          links.set(href, id)
          return id
        },
      })
      // what only the opened paragraph has takes no number and no relationship from the file
      const was = generateParagraphXml(opened, {
        ...ctx,
        allocateHyperlinkRel: (href) => links.get(href) ?? 'gone',
        allocateBookmarkId: undefined,
        allocateRevisionId: undefined,
      })
      const merged = mergeParagraph(original, was, now, carried)
      if (merged !== null) return merged
    }
    const own = lostMarkers(original, '').starts
    const fresh = (list?: string[]) =>
      list?.filter((name) => !own.includes(` w:name="${escapeXmlAttr(name)}"`))
    const xml = generateParagraphXml(
      {
        ...block,
        bookmarks: fresh(block.bookmarks),
        hiddenBookmarks: fresh(block.hiddenBookmarks),
      },
      ctx,
    )
    return withMarkers(xml, lostMarkers(original, xml, { names, carried }))
  }
}

/** ids of a written block: the paragraph's own w14:paraId again, no revision id twice */
export function blockIds(
  documentXml: string,
  elements: readonly Element[],
  finalBlocks: readonly SaveBlock[],
  allocateRevisionId: () => string,
): (xml: string, docxIndex: number | undefined) => string {
  const blocks = finalBlocks.map((fb) => ({
    kind: fb.kind,
    docxIndex: 'docxIndex' in fb ? fb.docxIndex : undefined,
  }))
  const keepParaId = paraIdKeeper(documentXml, elements, blocks)
  const keepRevisionIds = revisionIdKeeper(documentXml, elements, blocks, allocateRevisionId)
  return (xml, docxIndex) => keepRevisionIds(keepParaId(xml, docxIndex))
}

/**
 * A whole paragraph or table marked inserted or deleted as Word writes it: each run, paragraph
 * mark and row. The block's own XML when it says so already; null for any other block.
 */
export function markBlock(
  xml: string,
  revision: BlockRevisionMark | undefined,
  allocateId: () => string,
): string | null {
  if (!revision) return null
  // patched original bytes may still carry the content control's open (or close) tags: the
  // revision goes on the paragraph inside them, never around them
  const split = splitSdtShell(xml)
  const single = splitXmlChildren(split.inner).length === 1
  const { head, inner, tail } = single ? split : { head: '', inner: xml, tail: '' }
  if (new RegExp(`^<w:${revision.kind}(?:\\s|>)`).test(inner)) return xml
  if (!revision.over && readParagraphRevision(inner)) return xml
  const marked = (block: string, mark: BlockRevisionMark) => {
    const own = { ...mark, id: mark.id ?? allocateId() }
    return (
      paragraphRevisionXml(block, own, allocateId) ??
      (/^<w:tbl[\s>]/.test(block) ? tableRevisionXml(block, own, allocateId) : null)
    )
  }
  const { over } = revision
  const out = marked(over ? (marked(inner, over) ?? inner) : inner, revision)
  return out === null ? null : head + out + tail
}

/** new header and footer references of a section, in place of its own of the same kind */
export function replaceHfRefs(sectPr: string, tags: readonly string[]): string {
  for (const tag of tags)
    for (const kind of ['header', 'footer'] as const) {
      const type = hfReferenceTags(tag, kind).map(hfReferenceType)[0]
      if (type) sectPr = removeHfReference(sectPr, kind, type as 'default' | 'first' | 'even')
    }
  return injectIntoSectPr(sectPr, tags.join(''))
}
