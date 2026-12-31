// SPDX-License-Identifier: Apache-2.0
// The body blocks of a save beyond their own XML: the markup of an edited paragraph that no run
// holds, whole-block revisions in Word's form, and ids (docs/spec/docs-source-roundtrip.md,
// Writer hygiene).
import { generateParagraphXml, splitXmlChildren, type GenerateContext } from '../generate'
import { injectIntoParagraph } from '../perm-ranges'
import { removeHfReference, type SaveBlock } from '../patch'
import { hfReferenceTags, hfReferenceType, injectIntoSectPr } from '../section'
import type { GeneratedBlock, SdtShell } from '../types'
import {
  paragraphRevisionXml,
  readParagraphRevision,
  rewriteWrappedTable,
  splitSdtShell,
  tableRevisionXml,
  type BlockRevisionMark,
} from './block-revision-xml'
import { revisionIdKeeper } from './ids'
import { firstElement } from './values'
import { editedParagraph, itemsOf, partsOf, written } from './paragraph-merge'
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
  // Word reads left and right of a right-to-left paragraph the other way round, also when only
  // its style turns it, which the editor does not hold
  const directed = (block: GeneratedBlock): GeneratedBlock => {
    const heading = block.type === 'heading' ? ctx.headingStyleIds.get(block.level ?? 1) : undefined
    return block.format?.align && ctx.rtlByStyle?.(block.styleId ?? heading, block.list)
      ? { ...block, format: { ...block.format, bidiInherited: true } }
      : block
  }
  return ({ block: held, docxIndex, opened }) => {
    const block = directed(held)
    const el = docxIndex === undefined ? undefined : elements[docxIndex]
    const whole = el ? documentXml.slice(el.start, el.end) : ''
    // a paragraph in a content control: its own markup, inside the control's shell
    const shell = docxIndex === undefined ? undefined : shells.get(docxIndex)
    const original =
      shell && whole.startsWith(shell.openXml) && whole.endsWith(shell.closeXml)
        ? whole.slice(shell.openXml.length, whole.length - shell.closeXml.length)
        : whole
    if (!/^<w:p[\s>]/.test(original)) return generateParagraphXml(block, ctx)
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
    const was =
      opened &&
      generateParagraphXml(directed(opened), {
        ...ctx,
        allocateHyperlinkRel: (href) => links.get(href) ?? 'gone',
        allocateBookmarkId: undefined,
        allocateRevisionId: undefined,
      })
    return editedParagraph(original, was, now, carried)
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
 * mark and row. The block's own XML when it says so already or has no tracked form; null when it
 * is more than one element.
 */
export function markBlock(
  xml: string,
  revision: BlockRevisionMark | undefined,
  allocateId: () => string,
): string | null {
  if (!revision) return rewriteWrappedTable(xml, allocateId)
  // patched original bytes may still carry the content control's open (or close) tags: the
  // revision goes on the paragraph inside them, never around them
  const split = splitSdtShell(xml)
  const single = splitXmlChildren(split.inner).length === 1
  const { head, inner, tail } = single ? split : { head: '', inner: xml, tail: '' }
  if (new RegExp(`^<w:${revision.kind}(?:\\s|>)`).test(inner)) return xml
  if (!revision.over && readParagraphRevision(inner)) return xml
  const marked = (block: string, mark: BlockRevisionMark) => {
    const own = { ...mark, id: mark.id ?? allocateId() }
    const form =
      paragraphRevisionXml(block, own, allocateId) ??
      (/^<w:tbl[\s>]/.test(block) ? tableRevisionXml(block, own, allocateId) : null)
    if (form !== null || !single) return form
    // the paragraphs and rows of a control take the change too. An embedded document or a range
    // marker has no tracked form, and a w:ins or w:del around it is not valid: it stays as it is
    return /^<w:(?:sdt|customXml)[\s>]/.test(block)
      ? tableRevisionXml(block, own, allocateId)
      : block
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

// Once the body is joined, balancing an orphan cannot tell where its result stopped.
export function restoreFieldBoundaries(
  parts: string[],
  placed: readonly { part: number; docxIndex: number | undefined }[],
  elements: readonly Element[],
  documentXml: string,
) {
  const kept = new Map(placed.map(({ part, docxIndex }) => [docxIndex, part]))
  if (
    !elements.some(
      ({ start, end }, i) =>
        !kept.has(i) && documentXml.slice(start, end).includes('w:fldCharType'),
    )
  )
    return
  const stack: { first: number; start: number; code?: string }[] = []
  elements.forEach(({ start, end }, index) => {
    const xml = documentXml.slice(start, end)
    if (!xml.includes('w:fldCharType')) return
    const items = itemsOf(partsOf(firstElement(xml, 'w:p'))[2])
    items.forEach(({ key }, at) => {
      if (key === 'w:fldCharbegin') {
        stack.push({ first: index, start: at })
        return
      }
      const field = stack.at(-1)
      if (!field) return
      const { first } = field
      if (key === 'w:fldCharseparate' && first === index && !kept.has(first))
        field.code = written(items.slice(field.start, at + 1)) ?? undefined
      if (key !== 'w:fldCharend') return
      stack.pop()
      if (first === index || (kept.has(first) && kept.has(index))) return
      const results: number[] = []
      for (let i = first; i <= index; i++) {
        const part = kept.get(i)
        if (part !== undefined) results.push(part)
      }
      if (!results.length) return
      const left = results[0]!,
        right = results.at(-1)!
      const open = parts[left]!.replace(/^<w:p(\s[^>]*)?\/>$/, '<w:p$1></w:p>')
      // the editor may have written the field anew around what is left (a Zotero bibliography)
      const rest = results.map((part) => parts[part]!).join('')
      const count = (kind: string) => rest.split(`w:fldCharType="${kind}"`).length
      const missing = count('end') - count('begin')
      const code = /<w:instrText\b[^>]*>([^<]+)/.exec(field.code ?? '')?.[1]
      const both = !kept.has(first) && !kept.has(index)
      if (both && (!code || rest.includes(code))) return
      if (field.code && (both || missing > 0))
        parts[left] = injectIntoParagraph(open, field.code, '')
      if (both || missing < 0)
        parts[right] = injectIntoParagraph(parts[right]!, '', written([items[at]!])!)
    })
  })
}
