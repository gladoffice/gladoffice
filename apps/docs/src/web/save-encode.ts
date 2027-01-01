// SPDX-License-Identifier: Apache-2.0
// The encoders of Save As › Save as type (docs/spec/docs-format-entry.md): the current document
// as each of the formats save-as.ts lists.
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import type JSZip from 'jszip'
import type { JSONContent } from '@tiptap/core'
import type { MarkdownDiagnostic } from '../renderer/markdown-files'
import type { StyleMap } from '../renderer/style-gallery'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import { latexParserReady } from '@gladoffice/docs-core/editor/equation'
import {
  notesInHtml,
  notesMarkdown,
  type DocumentNotes,
} from '@gladoffice/docs-core/export-content'
import type { HeadingNumbering } from '@gladoffice/docs-core/numbered-headings'
import { documentPlainText } from '@gladoffice/docs-core/plain-text'
import {
  DocsFormatError,
  docsMainContentType,
  isDocsFamily,
  isDocsLegacy,
  type DocsConversionResult,
  type DocsFamily,
  type DocsFormat,
  type DocsLegacyFormat,
} from './docs-formats'
import { macroFormats } from './save-as'

interface DocsEncodeInput {
  /** the current document as a Word package (any of the four families) */
  docx(): Promise<Uint8Array>
  /** the live editor document */
  document(): JSONContent
  /** the document's notes, read with it */
  notes?(): DocumentNotes
  /** the document's styles (Word's built-ins under localized ids map like Word's own) */
  styles?(): StyleMap | undefined
  /** the document's lists, for the numbers of its headings */
  numbering?(): HeadingNumbering
  /** the page title of an HTML file */
  title: string
  /** a converter format from the current DOCX */
  convert(format: DocsLegacyFormat, docx: Uint8Array): Promise<DocsConversionResult>
  /** the Info chosen in the session (null: the file's own), which `.gladdoc` keeps whole */
  info?(): DocInfo | null
}
interface DocsEncoded {
  bytes: Uint8Array
  diagnostics: MarkdownDiagnostic[]
}

/** Encode the current document as `target`. Lossy targets warn; they never refuse. */
export async function encodeDocsAs(
  target: DocsFormat,
  input: Pick<DocsEncodeInput, 'title'> & Partial<DocsEncodeInput>,
): Promise<DocsEncoded> {
  if (isDocsFamily(target)) return repackage(await input.docx!(), target)
  if (target === 'gladdoc') {
    // the codec loads only now (docs/spec/gladdoc.md); the session's Info keeps the roles,
    // license, source and languages the Word package cannot hold (gladdoc.md, Info)
    const { docxToGladdocBytes } = await import('./gladdoc-format')
    const bytes = docxToGladdocBytes(await input.docx!(), undefined, input.info?.())
    return { bytes, diagnostics: [] }
  }
  if (isDocsLegacy(target)) {
    const docx = await repackage(await input.docx!(), 'docx')
    const converted = await input.convert!(target, docx.bytes)
    return {
      bytes: converted.bytes,
      diagnostics: [...docx.diagnostics, ...converted.diagnostics],
    }
  }
  const document = input.document!()
  if (target === 'txt') return plainText(document, input.notes?.())
  const exported = await lossyMarkdown(document, {
    styles: input.styles?.(),
    numbering: input.numbering?.(),
    notes: input.notes?.() ?? {},
    toHtml: target === 'html',
  })
  const { diagnostics, notes } = exported
  let text: string
  if (target === 'md') text = notesMarkdown(exported.markdown, notes!)
  else {
    const [{ markdownToHtml, renderMathInHtml }, { stripPicturesIn }, { documentLanguage }] =
      await Promise.all([
        import('@gladoffice/markdown-docx'),
        import('@gladoffice/ooxml-repair/picture'),
        import('@gladoffice/templates/detect-lang'),
      ])
    const languageOf = (words: string) => documentLanguage(words, '').lang
    const page = await markdownToHtml(exported.document!, input.title, languageOf)
    text = notesInHtml(await renderMathInHtml(stripPicturesIn(page)), notes!)
  }
  return { bytes: new TextEncoder().encode(text), diagnostics }
}

async function lossyMarkdown(
  document: JSONContent,
  options: {
    styles?: StyleMap
    numbering?: HeadingNumbering
    notes: DocumentNotes
    toHtml: boolean
  },
) {
  // the Markdown writer loads on the first such save (docs-text chunk)
  const { exportMarkdownFile } = await import('../renderer/markdown-files')
  const exported = await exportMarkdownFile(
    document,
    {
      id: String(document.attrs?.markdownId ?? 'save-as'),
      frontmatter: '',
      encoding: 'utf-8',
      bom: false,
      newline: '\n',
      warnings: [],
    },
    { lossy: true, ...options },
  )
  if (!exported.ok) {
    const details = exported.diagnostics.map((item) => item.code).join(', ')
    throw new DocsFormatError(`Markdown conversion failed: ${details}`, 'appDocsConversionFailed', {
      details,
    })
  }
  return exported
}

async function plainText(document: JSONContent, notes?: DocumentNotes): Promise<DocsEncoded> {
  await latexParserReady
  const { text, formatted } = documentPlainText(document, notes)
  return {
    bytes: new TextEncoder().encode(text),
    diagnostics: formatted
      ? [{ code: 'plain-text-formatting', path: 'doc', severity: 'warning' }]
      : [],
  }
}

/**
 * A Word package as another family: the main content type changes, and a family
 * without macros loses the VBA project, its relationships and content types (the one
 * `dropMacros` Sheets and the CLI use too, docs/spec/gladsheet.md, Macros). A changed package is
 * repaired: a document nobody edited comes as its own file, which may be signed.
 */
async function repackage(source: Uint8Array, target: DocsFamily): Promise<DocsEncoded> {
  const diagnostics: MarkdownDiagnostic[] = []
  let bytes = source
  const { dropMacros, hasMacros, repairPackage } = await import('@gladoffice/ooxml-repair')
  if (!macroFormats.has(target)) {
    if (hasMacros(source)) {
      bytes = await dropMacros(source)
      diagnostics.push({ code: 'macros-removed', path: 'word/vbaProject.bin', severity: 'warning' })
    }
  }
  const zip = await (await import('jszip')).default.loadAsync(bytes)
  const types = await xmlPart(zip, '[Content_Types].xml')
  const overrides = [...types.document.getElementsByTagNameNS('*', 'Override')]
  const main = overrides.find((node) => node.getAttribute('PartName') === '/word/document.xml')
  if (!main) throw new DocsFormatError('The document has no main part.', 'appDocsInvalidPackage')
  const changed = main.getAttribute('ContentType') !== docsMainContentType(target)
  main.setAttribute('ContentType', docsMainContentType(target))
  if (changed) {
    zip.file('[Content_Types].xml', types.serialize())
    bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
  }
  return { bytes: bytes === source ? source : await repairPackage(bytes, 'docx'), diagnostics }
}

async function xmlPart(zip: JSZip, path: string) {
  const text = (await zip.file(path)?.async('string')) ?? ''
  const document = new DOMParser().parseFromString(trustedHtml(text), 'application/xml')
  if (document.getElementsByTagName('parsererror').length)
    throw new DocsFormatError(
      `The document part ${path} is not valid XML.`,
      'appDocsInvalidPackage',
    )
  const prolog = /^<\?xml[^>]*\?>\s*/.exec(text)?.[0] ?? ''
  return {
    document,
    serialize: () =>
      prolog + new XMLSerializer().serializeToString(document).replace(/^<\?xml[^>]*\?>\s*/, ''),
  }
}
