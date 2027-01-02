// SPDX-License-Identifier: Apache-2.0
import { decodeImportText } from '@gladoffice/platform/text'
import { effectiveBidi } from '@gladoffice/docs-core/editor/direction'
import { safeLinkHref } from '@gladoffice/docs-core/editor/link-actions'
import { t } from '@gladoffice/docs-core/i18n/locale'
import { isCodeParagraph, isCodeStyle } from '@gladoffice/docs-core/code-paragraph'
import { writtenLevel } from '@gladoffice/docs-core/editor/headings'
import {
  exportContent,
  type DocumentNotes,
  type ExportNote,
} from '@gladoffice/docs-core/export-content'
import {
  withNumberedHeadings,
  type HeadingNumbering,
} from '@gladoffice/docs-core/numbered-headings'
import type { JSONContent } from '@tiptap/core'
import {
  encodeText,
  isUnicodeEncoding,
  type DecodedText,
  type TextEncodingName,
} from '@gladoffice/platform'
import {
  buildBlankDocx,
  drawingAltOf,
  parseDocx,
  saveDocx,
  type NewImage,
} from '@gladoffice/docx-engine'
import { withoutHtmlCode } from '@gladoffice/markdown-docx/html-code'
import { matchBlockMath, matchInlineMath } from '@gladoffice/markdown-docx/math-syntax'
import type { SourceBlock } from '@gladoffice/markdown-docx'
import {
  MARKUP_LIMITS,
  isMarkupLimitError,
  parseMarkdownOffThread,
} from '@gladoffice/markdown-docx/off-thread'
import { blocksToPmDoc, pmDocOptions, type PmNode } from '@gladoffice/docs-core/editor/convert'
import {
  equationsOf,
  formulaLatex,
  inlineEquationNodeJson,
  inlineMathLatex,
  latexParserReady,
} from '@gladoffice/docs-core/editor/equation'
import {
  FILE_TOO_COMPLEX,
  FILE_TOO_LARGE,
  INVALID_BYTES,
  type MarkdownBlockMetadata,
  type MarkdownContainer,
} from './markdown-metadata'
import { builtInStyleId, type StyleMap } from './style-gallery'
import { fromBase64 } from '@gladoffice/platform/base64'
import { defaultPaper } from '@gladoffice/platform/region-settings'

export interface MarkdownDiagnostic {
  code: string
  severity: 'warning' | 'error'
  path: string
}
export interface MarkdownSource {
  id: string
  frontmatter: string
  encoding: TextEncodingName
  bom: boolean
  newline: '\n' | '\r\n' | '\r'
  warnings: MarkdownDiagnostic[]
  /** the document as it was read, with the text of its blocks (docs/spec/docs-markdown-ui.md) */
  read?: SourceBlock
}
type Failure = { ok: false; diagnostics: MarkdownDiagnostic[] }
export type MarkdownImportResult =
  | Failure
  | {
      ok: true
      docxBytes: Uint8Array
      parsed: Awaited<ReturnType<typeof parseDocx>>
      document: PmNode
      source: MarkdownSource
      diagnostics: MarkdownDiagnostic[]
    }
export type MarkdownExportResult =
  | Failure
  | {
      ok: true
      bytes: Uint8Array
      markdown: string
      diagnostics: MarkdownDiagnostic[]
      /** what `markdown` was written from, in the shared Markdown schema */
      document?: JSONContent
      /** the notes whose marks the text has */
      notes?: ExportNote[]
    }
interface Plan {
  source: JSONContent
  metadata: MarkdownBlockMetadata
}
const diagnostic = (
  code: string,
  path: string,
  severity: 'warning' | 'error' = 'error',
): MarkdownDiagnostic => ({ code, path, severity })
const failed = (diagnostics: MarkdownDiagnostic[]): Failure => ({ ok: false, diagnostics })
const limitFailure = (error: unknown): Failure | null =>
  isMarkupLimitError(error)
    ? failed([diagnostic(error.reason === 'too-large' ? FILE_TOO_LARGE : FILE_TOO_COMPLEX, '')])
    : // raw HTML that the check below missed and the worker cannot parse without a DOM
      error instanceof Error && error.name === 'MarkupHtmlError'
      ? failed([diagnostic('unsupported-html', '')])
      : null
const hasErrors = (diagnostics: MarkdownDiagnostic[]) =>
  diagnostics.some((item) => item.severity === 'error')
const plain = (node: JSONContent): string =>
  node.type === 'text'
    ? (node.text ?? '')
    : node.type === 'hardBreak'
      ? '\n'
      : String(node.attrs?.text ?? '') + (node.content ?? []).map(plain).join('')
function unsafeLink(href: unknown): boolean {
  const scheme = /^([a-z][a-z\d+.-]*):/i.exec(
    // eslint-disable-next-line no-control-regex -- URL schemes must not hide behind ASCII controls.
    String(href ?? '').replace(/[\u0000-\u0020\u007f]/g, ''),
  )?.[1]
  return !!scheme && !['http', 'https', 'mailto'].includes(scheme.toLowerCase())
}

/** Refuse raw HTML before the shared parser can discard unsupported elements. Code stays literal. */
function containsRawHtml(markdown: string): boolean {
  let fence: { character: string; length: number } | null = null
  const prose: string[] = []
  for (const line of markdown.split('\n')) {
    const delimiter = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (delimiter) {
      if (!fence) fence = { character: delimiter[0], length: delimiter.length }
      else if (delimiter[0] === fence.character && delimiter.length >= fence.length) fence = null
      continue
    }
    if (!fence && !/^(?: {4}|\t)/.test(line)) prose.push(line)
  }
  return /<!--|<![A-Z]|<\/?[a-z][\w-]*(?:\s|\/?>)/i.test(
    withoutHtmlCode(prose.join('\n').replace(/(`+)[\s\S]*?\1/g, '')),
  )
}

/** The only image decoder accepts embedded raster data; no URL is ever fetched. */
export async function inlineImage(src: string): Promise<NewImage | null> {
  const match = /^data:(image\/(?:png|jpeg|gif));base64,([A-Za-z0-9+/=]+)$/i.exec(src)
  if (!match || typeof createImageBitmap !== 'function') return null
  try {
    const bytes = fromBase64(match[2])
    const bitmap = await createImageBitmap(new Blob([bytes], { type: match[1] }))
    try {
      return {
        base64: match[2],
        mime: match[1].toLowerCase() as NewImage['mime'],
        widthPx: bitmap.width,
        heightPx: bitmap.height,
      }
    } finally {
      bitmap.close()
    }
  } catch {
    return null
  }
}

/** Record only syntax that the existing DOCX mapping flattens; that mapping still produces every editing block. */
function planBlocks(document: JSONContent, diagnostics: MarkdownDiagnostic[]): Plan[] {
  const plans: Plan[] = []
  let nextId = 0
  const id = () => String(++nextId)
  function walk(
    node: JSONContent,
    containers: MarkdownContainer[],
    listLead = false,
    taskPrefix = false,
  ) {
    if (['bulletList', 'orderedList', 'taskList', 'blockquote'].includes(node.type ?? '')) {
      const parent = { id: id(), type: node.type!, attrs: node.attrs }
      for (const child of node.content ?? []) {
        if (child.type === 'listItem' || child.type === 'taskItem') {
          const item = { id: id(), type: child.type, attrs: child.attrs }
          let first = true
          for (const content of child.content ?? []) {
            const paragraph = content.type === 'paragraph'
            walk(
              content,
              [...containers, parent, item],
              paragraph && first,
              paragraph && first && child.type === 'taskItem',
            )
            if (paragraph) first = false
          }
        } else walk(child, [...containers, parent])
      }
      return
    }
    const metadata: MarkdownBlockMetadata = {
      containers,
      kind: node.type ?? '',
      attrs: node.attrs,
      listLead,
      taskPrefix,
    }
    if (
      (node.type === 'paragraph' || node.type === 'heading') &&
      !containers.some((parent) => /Item$/.test(parent.type)) &&
      node.content?.some((child) => child.type === 'image')
    ) {
      const group = id()
      const extra = { group, groupType: node.type, groupAttrs: node.attrs }
      let segment: JSONContent[] = []
      const flush = () => {
        const gap = segment.map(plain).join('')
        if (segment.some((child) => child.type !== 'text') || gap.trim())
          plans.push({ source: { ...node, content: segment }, metadata: { ...metadata, ...extra } })
        segment = []
        // a heading is one line
        return gap.trim() ? undefined : node.type === 'heading' ? gap.replace(/\n/g, ' ') : gap
      }
      for (const child of node.content) {
        if (child.type !== 'image') segment.push(child)
        else {
          const gap = flush()
          plans.push({
            source: child,
            metadata: {
              ...metadata,
              ...extra,
              kind: 'image',
              attrs: child.attrs,
              marks: child.marks,
              gap,
            },
          })
        }
      }
      flush()
    } else if (
      [
        'paragraph',
        'heading',
        'codeBlock',
        'horizontalRule',
        'table',
        'image',
        'blockMath',
      ].includes(node.type ?? '')
    )
      plans.push({ source: node, metadata })
    else diagnostics.push(diagnostic('unsupported-source-node', node.type ?? 'unknown'))
  }
  for (const node of document.content ?? []) walk(node, [])
  return plans
}

/** the Docs link of a text or picture; an unsafe one refuses the file */
function importLink(node: JSONContent, diagnostics: MarkdownDiagnostic[], path: string) {
  const link = node.marks?.find((mark) => mark.type === 'link')?.attrs
  if (!link) return []
  if (unsafeLink(link.href)) diagnostics.push(diagnostic('unsafe-link', path))
  return [{ type: 'link', attrs: { href: link.href, tooltip: link.title ?? null } }]
}

function importInline(
  nodes: JSONContent[] | undefined,
  diagnostics: MarkdownDiagnostic[],
  path: string,
): PmNode[] {
  return (nodes ?? []).flatMap((node): PmNode[] => {
    if (node.type === 'text') {
      const marks = (node.marks ?? []).flatMap((mark) => {
        if (mark.type === 'code')
          return [
            { type: 'markdownCode' },
            {
              type: 'docTextStyle',
              attrs: { font: 'Consolas', fontAscii: 'Consolas', styleId: 'HTMLCode' },
            },
          ]
        if (mark.type === 'link') return importLink(node, diagnostics, path)
        if (['bold', 'italic', 'strike'].includes(mark.type)) return [mark]
        diagnostics.push(diagnostic('unsupported-source-mark', path))
        return []
      })
      const marked = marks.length ? { marks } : {}
      return (node.text ?? '')
        .split(/\n[ \t]*/)
        .flatMap((text, index) => [
          ...(index ? [{ type: 'hardBreak', attrs: { softBreak: true }, ...marked }] : []),
          ...(text ? [{ type: 'text', text, ...marked }] : []),
        ])
    }
    if (node.type === 'hardBreak') return [{ type: 'hardBreak' }]
    if (node.type === 'inlineMath') {
      const latex = String(node.attrs?.latex ?? '')
      try {
        return [inlineEquationNodeJson(latex)]
      } catch {
        // its source, in the font of a refused block formula (markdown-docx docx.ts)
        const font = { type: 'docTextStyle', attrs: { font: 'Consolas', fontAscii: 'Consolas' } }
        return [{ type: 'text', text: `$${latex}$`, marks: [{ type: 'markdownFormula' }, font] }]
      }
    }
    if (node.type === 'image') {
      // the alt text, else the word for a picture: never a data: URL as text (owner decision
      // under delegation, 2026-11-12; docs/spec/docs-markdown-ui.md)
      const placeholder = `[${node.attrs?.alt || t('ribbonPicture')}]`
      diagnostics.push(diagnostic('image-not-embedded', path, 'warning'))
      return [
        {
          type: 'text',
          text: placeholder,
          marks: [
            { type: 'markdownImage', attrs: { source: node.attrs, placeholder } },
            ...importLink(node, diagnostics, path),
          ],
        },
      ]
    }
    diagnostics.push(diagnostic('unsupported-source-node', path))
    return []
  })
}

function enrich(node: PmNode, plan: Plan, diagnostics: MarkdownDiagnostic[], path: string): PmNode {
  const source = plan.source,
    metadata = plan.metadata
  const attrs = { ...node.attrs, markdown: metadata }
  if (source.type === 'image') {
    importLink(source, diagnostics, path)
    const loaded =
      node.type === 'docProtected' && node.attrs?.blockType === 'image' && node.attrs.imageDataUrl
    if (!loaded) diagnostics.push(diagnostic('image-not-embedded', path, 'warning'))
    return {
      type: 'docProtected',
      attrs: {
        ...attrs,
        blockType: 'image',
        imageDataUrl: loaded || null,
        brokenImage: !loaded,
        ...(source.attrs?.alt && { alt: { text: String(source.attrs.alt) } }),
        label: String(source.attrs?.alt || source.attrs?.src || ''),
        imageWidthPx: node.attrs?.imageWidthPx ?? 160,
        imageHeightPx: node.attrs?.imageHeightPx ?? 100,
      },
    }
  }
  if (source.type === 'table') {
    return {
      ...node,
      attrs,
      content: node.content?.map((row, r) => ({
        ...row,
        content: row.content?.map((cell, c) => {
          const original = source.content?.[r]?.content?.[c]
          if (!original) {
            diagnostics.push(diagnostic('import-mapping', `${path}/${r}/${c}`))
            return cell
          }
          return {
            ...cell,
            attrs: {
              ...cell.attrs,
              markdown: { header: original.type === 'tableHeader', align: original.attrs?.align },
            },
            content: (original.content ?? []).map((paragraph) => ({
              type: 'docParagraph',
              content: importInline(paragraph.content, diagnostics, `${path}/${r}/${c}`),
            })),
          }
        }),
      })),
    }
  }
  if (
    source.type === 'blockMath' ||
    source.type === 'horizontalRule' ||
    source.type === 'codeBlock'
  )
    return { ...node, attrs }
  const content = importInline(source.content, diagnostics, path)
  if (metadata.taskPrefix) {
    const checked = metadata.containers.at(-1)?.attrs?.checked
    content.unshift({ type: 'text', text: checked ? '☑ ' : '☐ ' })
  }
  return { ...node, attrs, content }
}

/**
 * The text in the source's encoding; a legacy encoding that cannot hold a character the
 * text now has writes UTF-8 instead (docs/spec/conversions.md, Text encodings).
 */
export async function encodeSource(
  text: string,
  source: { encoding: TextEncodingName; bom: boolean },
): Promise<Uint8Array> {
  if (isUnicodeEncoding(source.encoding)) return encodeText(text, source.encoding, source.bom)
  const legacy = await import('@gladoffice/platform/text-legacy')
  return legacy.encodeText(text, source.encoding, source.bom) ?? encodeText(text, 'utf-8', false)
}

/**
 * The text in a file: UTF-8 and UTF-16 with a BOM here, other encodings by the platform's
 * legacy reader, loaded only for such a file (docs/spec/conversions.md, Budgets).
 */
export async function decodeAnyText(bytes: Uint8Array, html = false): Promise<DecodedText | null> {
  return (
    decodeImportText(bytes, html) ??
    (await import('@gladoffice/platform/text-legacy')).decodeText(bytes)
  )
}

/** Import .md into the existing DOCX editing model, retaining the semantic document separately. */
export async function importMarkdownFile(bytes: Uint8Array): Promise<MarkdownImportResult> {
  if (bytes.length > MARKUP_LIMITS.maxChars) return failed([diagnostic(FILE_TOO_LARGE, '')])
  const decoded = await decodeAnyText(bytes)
  if (!decoded) return failed([diagnostic('invalid-encoding', '')])
  // $LaTeX$ becomes equations with the parser, which loads just after the editor
  await latexParserReady
  const diagnostics: MarkdownDiagnostic[] = decoded.lossy
    ? [diagnostic(INVALID_BYTES, '', 'warning')]
    : []
  const frontmatter =
    // the blank lines after it belong to it, so a save keeps them exactly
    /^(---(?:\r\n|\n|\r)[\s\S]*?(?:\r\n|\n|\r)(?:---|\.\.\.)(?:(?:\r\n|\n|\r)+|$))/.exec(
      decoded.text,
    )?.[1] ?? ''
  const source: MarkdownSource = {
    id: crypto.randomUUID(),
    frontmatter,
    encoding: decoded.encoding,
    bom: decoded.bom,
    warnings: [],
    newline: (/\r\n|\r|\n/.exec(decoded.text)?.[0] as MarkdownSource['newline']) ?? '\n',
  }
  try {
    const body = decoded.text.slice(frontmatter.length).replace(/\r\n?/g, '\n')
    if (containsRawHtml(body)) return failed([diagnostic('unsupported-html', '')])
    // in a worker, with the size, nesting and time limits
    const document = await parseMarkdownOffThread(body)
    const plans = planBlocks(document, diagnostics)
    if (hasErrors(diagnostics)) return failed(diagnostics)
    const { mapDocToSaveBlocks, withSource } = await import('@gladoffice/markdown-docx')
    const blank = await parseDocx(await buildBlankDocx({ paperSize: defaultPaper() }))
    const mapping = await mapDocToSaveBlocks(document, blank, inlineImage)
    const docxBytes = await saveDocx(blank, mapping.blocks, mapping.options)
    const parsed = await parseDocx(docxBytes)
    const editing = blocksToPmDoc(parsed.blocks, undefined, pmDocOptions(parsed))
    if (!plans.length && editing.content?.length === 1)
      plans.push({ source: { type: 'paragraph' }, metadata: { containers: [], kind: 'paragraph' } })
    if (plans.length !== editing.content?.length)
      return failed([...diagnostics, diagnostic('import-mapping', '')])
    editing.attrs = { markdownId: source.id }
    editing.content = editing.content.map((node, index) =>
      enrich(node, plans[index], diagnostics, String(index)),
    )
    if (hasErrors(diagnostics)) return failed(diagnostics)
    if (document.source) source.read = withSource(markdownTree(editing, []), document.source)
    return { ok: true, docxBytes, parsed, document: editing, source, diagnostics }
  } catch (error) {
    return limitFailure(error) ?? failed([...diagnostics, diagnostic('conversion-failed', '')])
  }
}

/** Word's character styles Markdown has an element for (docs/spec/docs-built-in-styles.md) */
const CHAR_STYLE_MARKS: Record<string, string> = {
  HTMLCode: 'code',
  Emphasis: 'italic',
  SubtleEmphasis: 'italic',
  IntenseEmphasis: 'italic',
  Strong: 'bold',
}
const QUOTE_STYLES = new Set(['Quote', 'IntenseQuote'])

const isFormulaSource = (node: JSONContent) =>
  node.marks?.some((mark) => mark.type === 'markdownFormula')

const isSoftBreak = (node?: JSONContent) => !!node?.attrs?.softBreak

/**
 * The nodes, a formula's source in one node however marks split it, and no wrapped line that was
 * emptied: a blank line would end the paragraph.
 */
function liveNodes(nodes: JSONContent[] = []): JSONContent[] {
  const live: JSONContent[] = []
  for (const node of nodes) {
    while (node.type === 'hardBreak' && /^[ \t]*$/.test(live.at(-1)?.text ?? 'x')) live.pop()
    const last = live.at(-1)
    if (last && isFormulaSource(last) && isFormulaSource(node))
      live[live.length - 1] = { ...last, text: `${last.text}${node.text}` }
    else if (isSoftBreak(last) && node.type === 'hardBreak') live[live.length - 1] = node
    else if (last?.type !== 'hardBreak' || !isSoftBreak(node)) live.push(node)
  }
  return live
}

interface MarkdownExportOptions {
  lossy?: boolean
  /** the tree is for an HTML page, which has raised and lowered text; Markdown has no form for it */
  toHtml?: boolean
  /** the document's styles, to recognize Word's built-ins under localized ids */
  styles?: StyleMap
  /** the document's lists, for the numbers of its headings */
  numbering?: HeadingNumbering
  /** the document's notes, whose marks notesMarkdown or notesInHtml writes; without them a mark
   * has no Markdown form */
  notes?: DocumentNotes
}

function pictureMarks(node: JSONContent) {
  const href = safeLinkHref(node.attrs?.imageHref)
  return href ? [{ type: 'link', attrs: { href } }] : undefined
}

function exportInline(
  nodes: JSONContent[] | undefined,
  diagnostics: MarkdownDiagnostic[],
  path: string,
  { styles, notes, lossy, toHtml }: MarkdownExportOptions,
): JSONContent[] {
  return liveNodes(nodes).flatMap((inline): JSONContent[] => {
    const node = isSoftBreak(inline) ? { ...inline, type: 'text', text: '\n' } : inline
    if (node.type === 'hardBreak') return [{ type: 'hardBreak' }]
    if (node.type === 'docNoteRef' && notes) return [{ ...node, type: 'noteRef' }]
    const latex = node.type === 'docInlineMath' && inlineMathLatex(node.attrs)
    if (latex) return [{ type: 'inlineMath', attrs: { latex } }]
    // a picture inline in a line or in a table cell: an image, as a block picture is
    if (node.type === 'docInlineImage' && node.attrs?.dataUrl && !node.attrs.rule) {
      const src = String(node.attrs.dataUrl)
      if (!src.startsWith('data:image/')) {
        diagnostics.push(diagnostic('unsupported-image-source', path))
        return []
      }
      const alt = drawingAltOf(String(node.attrs.xml ?? ''))?.text ?? ''
      return [{ type: 'image', attrs: { src, alt, title: null }, marks: pictureMarks(node) }]
    }
    if (node.type !== 'text') {
      const formula = node.type === 'docInlineMath'
      diagnostics.push(diagnostic(formula ? 'unsupported-formula' : 'unsupported-node', path))
      const text = plain(node)
      return text ? [{ type: 'text', text }] : []
    }
    if (isFormulaSource(node)) {
      const formula = matchInlineMath(node.text ?? '')
      if (formula && formula.raw === node.text)
        return [{ type: 'inlineMath', attrs: { latex: formula.latex } }]
    }
    const marks = (node.marks ?? []).flatMap((mark) => {
      if (mark.type === 'markdownCode') return [{ type: 'code' }]
      if (mark.type === 'link') {
        if (unsafeLink(mark.attrs?.href)) {
          diagnostics.push(diagnostic('unsafe-link', path))
          return []
        }
        return [
          { type: 'link', attrs: { href: mark.attrs?.href, title: mark.attrs?.tooltip ?? null } },
        ]
      }
      if (['bold', 'italic', 'strike'].includes(mark.type)) return [mark]
      if (mark.type === 'docTextStyle') {
        const kind = CHAR_STYLE_MARKS[builtInStyleId(mark.attrs?.styleId, styles) ?? '']
        const raised = lossy && mark.attrs?.vertAlign
        if (raised && !toHtml) diagnostics.push(diagnostic('unsupported-mark', path))
        return [
          ...(kind ? [{ type: kind }] : []),
          ...(raised && toHtml
            ? [{ type: 'raised', attrs: { tag: raised === 'superscript' ? 'sup' : 'sub' } }]
            : []),
        ]
      }
      if (['ins', 'markdownFormula', 'markdownImage'].includes(mark.type)) return []
      diagnostics.push(diagnostic('unsupported-mark', path))
      return []
    })
    const image = node.marks?.find((mark) => mark.type === 'markdownImage')
    if (image) {
      if (node.text !== image.attrs?.placeholder)
        diagnostics.push(diagnostic('edited-image-placeholder', path))
      const link = marks.filter((mark) => mark.type === 'link')
      return [{ type: 'image', attrs: image.attrs?.source, marks: link }]
    }
    // a run with both the Code style and the Markdown code mark is one code span
    const unique = marks.filter(
      (mark, index) => marks.findIndex((other) => other.type === mark.type) === index,
    )
    return [{ type: 'text', text: node.text, ...(unique.length ? { marks: unique } : {}) }]
  })
}

/** A code block's text and note marks. */
const codeContent = (node: JSONContent, { notes }: MarkdownExportOptions): JSONContent[] =>
  (node.content ?? []).flatMap((each) => {
    if (each.type === 'docNoteRef' && notes) return { ...each, type: 'noteRef' }
    const text = plain(each)
    return text ? { type: 'text', text } : []
  })

/** What a format cannot hold is reduced to its text, never silently dropped. */
const textParagraph = (node: JSONContent): JSONContent => {
  const text = plain(node)
  return { type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) }
}

function exportBlock(
  node: JSONContent,
  diagnostics: MarkdownDiagnostic[],
  path: string,
  options: MarkdownExportOptions,
): JSONContent {
  const metadata = node.attrs?.markdown as MarkdownBlockMetadata | null
  if (node.type === 'docTable')
    return {
      type: 'table',
      attrs: { dir: node.attrs?.bidiVisual ? 'rtl' : null },
      content: (node.content ?? []).map((row, r) => ({
        type: 'tableRow',
        content: (row.content ?? []).map((cell, c) => {
          if (
            Number(cell.attrs?.colspan ?? 1) > 1 ||
            Number(cell.attrs?.rowspan ?? 1) > 1 ||
            cell.content?.length !== 1 ||
            cell.content?.[0]?.type !== 'docParagraph'
          )
            diagnostics.push(diagnostic('unsupported-table', `${path}/${r}/${c}`))
          return {
            type: (cell.attrs?.markdown?.header ?? r === 0) ? 'tableHeader' : 'tableCell',
            attrs: {
              align: cell.attrs?.markdown?.align,
              colspan: cell.attrs?.colspan ?? 1,
              rowspan: cell.attrs?.rowspan ?? 1,
              dir: effectiveBidi(cell.content?.[0]?.attrs ?? {}) ? 'rtl' : null,
            },
            content: [
              {
                type: 'paragraph',
                content: (cell.content ?? [])
                  .map((each) =>
                    exportInline(each.content, diagnostics, `${path}/${r}/${c}`, options),
                  )
                  .filter((inline) => inline.length)
                  .flatMap((inline, i) => (i ? [{ type: 'text', text: ' ' }, ...inline] : inline)),
              },
            ],
          }
        }),
      })),
    }
  if (node.type === 'docProtected') {
    if (node.attrs?.blockType === 'image') {
      const original = metadata?.kind === 'image' ? metadata.attrs : undefined
      const replacement = node.attrs.imageReplace ?? node.attrs.genImage
      const src = replacement
        ? `data:${replacement.mime};base64,${replacement.base64}`
        : (original?.src ?? node.attrs.imageDataUrl)
      // the text given in Docs is newer than the file's
      const described = node.attrs.alt?.text ?? node.attrs.genImage?.altText
      const alt = described ?? original?.alt ?? node.attrs.label ?? ''
      if (!src || String(src).startsWith('blob:')) {
        diagnostics.push(diagnostic('unsupported-image-source', path))
        return textParagraph({ type: 'text', text: alt })
      }
      return {
        type: 'image',
        attrs: {
          ...original,
          src,
          alt,
          title: original?.title ?? null,
        },
        marks: metadata?.marks ?? pictureMarks(node),
      }
    }
    const blockLatex = formulaLatex(node.attrs?.formulaDisplay)
    if (blockLatex) return { type: 'blockMath', attrs: { latex: blockLatex } }
    diagnostics.push(diagnostic('unsupported-node', path))
    const tokens = node.attrs?.formulaDisplay?.tokens ?? []
    return textParagraph({ type: 'text', text: tokens.join(' ') })
  }
  // a text box, caption or form line, as text
  if (node.attrs?.kept) diagnostics.push(diagnostic('unsupported-node', path))
  if (!['docParagraph', 'docHeading', 'docListItem'].includes(node.type ?? '')) {
    diagnostics.push(diagnostic('unsupported-node', path))
    return textParagraph(node)
  }
  if (metadata?.kind === 'horizontalRule') {
    if (plain(node)) diagnostics.push(diagnostic('edited-divider', path))
    return { type: 'horizontalRule' }
  }
  if (metadata?.kind === 'codeBlock') {
    if (node.type !== 'docParagraph') diagnostics.push(diagnostic('changed-block-kind', path))
    return {
      type: 'codeBlock',
      attrs: metadata.attrs,
      content: codeContent(node, options),
    }
  }
  if (!metadata && node.type === 'docParagraph' && isCodeParagraph(node, options.styles))
    return { type: 'codeBlock', content: codeContent(node, options) }
  // a block outside the LaTeX subset opened as its `$$…$$` source (markdown-docx docx.ts): a
  // formula for as long as its text is one and no more
  const source = metadata?.kind === 'blockMath' ? plain(node).trim() : ''
  const formula = matchBlockMath(source)
  if (formula?.latex && formula.raw === source && !formula.latex.includes('$$'))
    return { type: 'blockMath', attrs: { latex: formula.latex } }
  const content = exportInline(node.content, diagnostics, path, options)
  if (metadata?.taskPrefix) {
    const first = content[0]
    if (first?.type !== 'text' || !/^[☐☑] /.test(first.text ?? ''))
      diagnostics.push(diagnostic('edited-task-marker', path))
    else {
      first.text = first.text!.slice(2)
      if (!first.text) content.shift()
    }
  }
  if (node.type === 'docHeading')
    // a heading is one line
    for (const each of content) if (each.type === 'text') each.text = each.text?.replace(/\n/g, ' ')
  // an item whose first line was emptied starts with the next one
  if (!metadata?.group && content[0]?.text === '\n') content.shift()
  return {
    type: node.type === 'docHeading' ? 'heading' : 'paragraph',
    attrs: {
      ...(node.type === 'docHeading' ? { level: writtenLevel(node.attrs?.level) } : {}),
      ...(effectiveBidi(node.attrs ?? {}) ? { dir: 'rtl' } : {}),
    },
    content,
  }
}

/**
 * Serialize the live enriched document. Unsupported content returns no replacement bytes,
 * unless the export is `lossy` (Save As in another format, docs/spec/docs-format-entry.md):
 * then it is reduced to its text and every finding is a warning.
 */
export async function exportMarkdownFile(
  edited: JSONContent,
  source: MarkdownSource,
  options: MarkdownExportOptions = {},
): Promise<MarkdownExportResult> {
  // a file's equations have their LaTeX read from the OMML with the parser's reader
  await latexParserReady
  const diagnostics: MarkdownDiagnostic[] = [...(source.warnings ?? [])]
  const { document, notes, hidden } = exportContent(edited, options.notes)
  if (hidden) diagnostics.push(diagnostic('unsupported-mark', 'doc'))
  if (!options.lossy && document.attrs?.markdownId !== source.id)
    return failed([diagnostic('missing-metadata', '')])
  const { numbering } = options
  const root = markdownTree(
    numbering ? withNumberedHeadings(document, numbering, true) : document,
    diagnostics,
    options,
  )
  if (options.lossy) {
    const seen = new Set<string>()
    const findings = diagnostics.filter((item) => {
      const key = `${item.code} ${item.path}`
      return !seen.has(key) && !!seen.add(key)
    })
    diagnostics.splice(
      0,
      diagnostics.length,
      ...findings.map((item) => ({ ...item, severity: 'warning' as const })),
    )
  } else if (hasErrors(diagnostics)) return failed(diagnostics)
  try {
    const { serializeMarkdown } = await import('@gladoffice/markdown-docx')
    let body = await serializeMarkdown(root, source.read)
    // a copy in another format; a Markdown file's own save keeps its pictures as they are
    if (options.lossy)
      body = (await import('@gladoffice/ooxml-repair/picture')).stripPicturesIn(body)
    const markdown =
      source.frontmatter +
      (/[^\r\n]$/.test(source.frontmatter) ? source.newline : '') +
      (source.read ? body : `${body.trimEnd()}\n`).replace(/\r\n?|\n/g, source.newline)
    return {
      ok: true,
      markdown,
      bytes: await encodeSource(markdown, source),
      diagnostics,
      document: root,
      notes,
    }
  } catch {
    return failed([...diagnostics, diagnostic('conversion-failed', '')])
  }
}

/** The document as the shared parser's tree, its containers rebuilt from the metadata. */
function markdownTree(
  document: JSONContent,
  diagnostics: MarkdownDiagnostic[],
  options: MarkdownExportOptions = {},
): JSONContent {
  const root: JSONContent = { type: 'doc', content: [] }
  let stack: { id: string; node: JSONContent }[] = []
  let lastGroup: string | undefined
  let lastLeaf: JSONContent | undefined
  let lastStyledCode = false
  let quoteId: string | undefined
  let previousListLead: string | undefined
  const inferred: (MarkdownContainer & { next?: number })[] = []
  const blocks = (document.content ?? []).flatMap((node, index) => {
    const formula = node.attrs?.formulaDisplay
    if (!formula) return [{ node, index }]
    return equationsOf(formula).map((formulaDisplay) => ({
      node: { ...node, attrs: { ...node.attrs, formulaDisplay } },
      index,
    }))
  })
  for (const { node, index } of blocks) {
    const metadata = node.attrs?.markdown as MarkdownBlockMetadata | undefined
    let containers: MarkdownContainer[] =
      metadata?.containers?.map((item) => ({ ...item, attrs: { ...item.attrs } })) ?? []
    // a Word document's Quote paragraphs: consecutive ones form one block quote
    const styled = metadata ? undefined : builtInStyleId(node.attrs?.styleId, options.styles)
    if (node.type === 'docParagraph' && styled && QUOTE_STYLES.has(styled)) {
      quoteId ??= `quote-${index}`
      containers = [{ id: quoteId, type: 'blockquote' }]
    } else quoteId = undefined
    if (metadata?.listLead && !metadata.taskPrefix) {
      if (node.type !== 'docListItem')
        containers = containers.filter((item) => item.type === 'blockquote')
      else {
        const lists = containers.filter((item) => /List$/.test(item.type))
        if (Number(node.attrs?.ilvl ?? 0) !== Math.min(4, lists.length - 1))
          diagnostics.push(diagnostic('changed-list-depth', String(index)))
        const list = lists.at(-1)
        const type = node.attrs?.kind === 'ordered' ? 'orderedList' : 'bulletList'
        if (list && list.type !== type) {
          list.type = type
          list.id += `-${type}`
          list.attrs = type === 'orderedList' ? { start: 1 } : {}
        }
      }
    }
    if (node.type === 'docListItem' && !containers.some((item) => /Item$/.test(item.type))) {
      const level = Math.max(0, Math.min(Number(node.attrs?.ilvl ?? 0), 8))
      const type = node.attrs?.kind === 'ordered' ? 'orderedList' : 'bulletList'
      inferred.length = Math.min(inferred.length, level * 2 + 1)
      const value: number | undefined = type === 'orderedList' ? node.attrs?.listValue : undefined
      // Markdown counts on by itself: another number starts a list of its own
      if (value !== undefined && value !== (inferred[level * 2]?.next ?? value))
        inferred.length = level * 2
      for (let depth = 0; depth <= level; depth++) {
        const at = depth * 2
        if (!inferred[at] || inferred[at].type !== type)
          inferred[at] = {
            id: `list-${index}-${depth}`,
            type,
            attrs: depth === level && type === 'orderedList' ? { start: value ?? 1 } : undefined,
          }
        if (!inferred[at + 1] || depth === level)
          inferred[at + 1] = { id: `item-${index}-${depth}`, type: 'listItem' }
      }
      if (value !== undefined) inferred[level * 2].next = value + 1
      containers = inferred.slice(0, (level + 1) * 2)
    } else inferred.length = 0
    const item = containers.at(-1)
    if (metadata?.listLead && node.type === 'docListItem' && item) {
      if (previousListLead === item.id) item.id = `${item.id}-split-${index}`
      previousListLead = metadata.containers.at(-1)?.id
    } else previousListLead = undefined
    if (metadata?.taskPrefix && item?.type === 'taskItem')
      item.attrs = { ...item.attrs, checked: plain(node).startsWith('☑') }
    let common = 0
    while (
      common < containers.length &&
      common < stack.length &&
      containers[common].id === stack[common].id
    )
      common++
    stack = stack.slice(0, common)
    for (const container of containers.slice(common)) {
      const parent = stack.at(-1)?.node ?? root
      const next: JSONContent = { type: container.type, attrs: container.attrs, content: [] }
      if (node.type === 'docListItem' && effectiveBidi(node.attrs ?? {}))
        next.attrs = { ...next.attrs, dir: 'rtl' }
      parent.content!.push(next)
      stack.push({ id: container.id, node: next })
    }
    const parent = stack.at(-1)?.node ?? root
    const leaf = exportBlock(node, diagnostics, String(index), options)
    const styledCode =
      !metadata && leaf.type === 'codeBlock' && isCodeStyle(node.attrs?.styleId, options.styles)
    if (metadata?.group && lastGroup === metadata.group && lastLeaf) {
      if (metadata.gap) lastLeaf.content!.push({ type: 'text', text: metadata.gap })
      lastLeaf.content!.push(...(leaf.type === 'image' ? [leaf] : (leaf.content ?? [])))
    } else if (styledCode && lastStyledCode && lastLeaf && lastLeaf === parent.content!.at(-1)) {
      // a Word document's consecutive Code paragraphs are one fenced block
      lastLeaf.content!.push({ type: 'text', text: '\n' }, ...leaf.content!)
    } else {
      const next =
        metadata?.group && leaf.type === 'image'
          ? { type: metadata.groupType ?? 'paragraph', attrs: metadata.groupAttrs, content: [leaf] }
          : leaf
      parent.content!.push(next)
      lastLeaf = next
    }
    lastGroup = metadata?.group
    lastStyledCode = styledCode
  }
  return root
}
