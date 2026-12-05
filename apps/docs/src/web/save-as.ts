// SPDX-License-Identifier: Apache-2.0
// Save As › Save as type (docs/spec/docs-format-entry.md): the formats Docs writes and
// the encoders that turn the current document into each of them.
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import JSZip from 'jszip'
import type { JSONContent } from '@tiptap/core'
import type { OfficeFile, SaveFormat } from '@gladoffice/platform'
import type { MarkdownDiagnostic } from '../renderer/markdown-files'
import type { StyleMap } from '../renderer/style-gallery'
import type { DocsExportFormat } from '../renderer/file-export'
import {
  DocsFormatError,
  docsMainContentType,
  docsMimeType,
  isDocsFamily,
  isDocsLegacy,
  type DocsConversionResult,
  type DocsFamily,
  type DocsFormat,
  type DocsLegacyFormat,
} from './docs-formats'

const extensions: Record<DocsFormat, string[]> = {
  docx: ['docx'],
  docm: ['docm'],
  dotx: ['dotx'],
  dotm: ['dotm'],
  doc: ['doc'],
  odt: ['odt'],
  rtf: ['rtf'],
  gladdoc: ['gladdoc'],
  txt: ['txt'],
  md: ['md', 'markdown'],
  html: ['html', 'htm'],
}
const order: DocsFormat[] = [
  'docx',
  'docm',
  'dotx',
  'dotm',
  'gladdoc',
  'doc',
  'odt',
  'rtf',
  'txt',
  'md',
  'html',
]
/** Save as type's folder form of `.gladdoc`, encoded as `gladdoc` (docs/spec/gladdoc.md) */
export const GLADDOC_FOLDER = 'gladdoc_folder'
const textFormats = new Set<DocsFormat>(['txt', 'md', 'html'])
const macroFormats = new Set<DocsFormat>(['docm', 'dotm'])
/** the formats that carry embedded fonts (docs/spec/font-embedding.md, 2) */
const fontFormats = new Set<DocsFormat>(['docx', 'docm', 'dotx', 'dotm', 'gladdoc'])

/**
 * The Save As list of a document in `source`: the four Word families and `.gladdoc` (a
 * file, and a folder where the shell can write one: docs/spec/gladdoc.md) always, the
 * converter formats while the converter can write them, and the text formats, which
 * are copies unless they are the source's own.
 */
export function docsSaveFormats(
  source: DocsFormat,
  options: { macros: boolean; canExport?: (format: DocsLegacyFormat) => boolean },
): SaveFormat[] {
  return order
    .filter((format) => !isDocsLegacy(format) || format === source || options.canExport?.(format))
    .flatMap((format): SaveFormat[] => {
      const notice =
        format === source
          ? undefined
          : textFormats.has(format)
            ? 'lossy'
            : isDocsLegacy(format)
              ? 'converter'
              : options.macros && !macroFormats.has(format)
                ? 'macros'
                : undefined
      // a converter or text type drops the macros too: its own notice, then the macros
      // caution (docs/spec/conversions.md, 11)
      const alsoMacros =
        options.macros && (notice === 'lossy' || notice === 'converter') && format !== source
      const entry: SaveFormat = {
        id: format,
        extensions: [...extensions[format]],
        mimeType: docsMimeType(format),
        ...(notice ? { notice } : {}),
        ...(fontFormats.has(format) ? { fonts: true as const } : {}),
        ...(alsoMacros ? { macros: true as const } : {}),
        // a text type cannot hold the whole document: it is written as a copy and the tab
        // keeps its own (docs/spec/shell.md, Save as type › A lossy Save As writes a copy)
        ...(format !== source && textFormats.has(format) ? { export: true as const } : {}),
      }
      // the same package as a folder; the shell offers it only where it can write folders
      return format === 'gladdoc'
        ? [entry, { ...entry, id: GLADDOC_FOLDER, extensions: ['gladdoc'], folder: true }]
        : [entry]
    })
}

/** File › Export's formats beyond Save As (docs/spec/agent-rpc.md, Workspace control). */
export const DOCS_EXPORT_FORMATS: readonly (SaveFormat & { id: DocsExportFormat })[] = [
  { id: 'pdf', extensions: ['pdf'], mimeType: 'application/pdf' },
  // every page as a PNG in a ZIP; one PNG for a one-page document
  { id: 'images', extensions: ['zip', 'png'], mimeType: 'application/zip' },
  // a standalone page that looks like the document (Save As html writes its structure)
  { id: 'html', extensions: ['html'], mimeType: 'text/html' },
  // File › Export › EPUB without a dialog (docs/spec/conversions.md 10.7; option group `epub`)
  { id: 'epub', extensions: ['epub'], mimeType: 'application/epub+zip' },
]

/** The file name in another format: the known document extension is replaced. */
export function savedName(name: string, format: DocsFormat): string {
  return (
    name.replace(/\.(?:docx|docm|dotx|dotm|gladdoc|doc|odt|rtf|txt|md|markdown|html?)$/i, '') +
    `.${extensions[format][0]}`
  )
}

interface DocsEncodeInput {
  /** the current document as a Word package (any of the four families) */
  docx(): Promise<Uint8Array>
  /** the live editor document */
  document(): JSONContent
  /** the document's styles (Word's built-ins under localized ids map like Word's own) */
  styles?(): StyleMap | undefined
  /** the page title of an HTML file */
  title: string
  /** a converter format from the current DOCX */
  convert(format: DocsLegacyFormat, docx: Uint8Array): Promise<DocsConversionResult>
}
interface DocsEncoded {
  bytes: Uint8Array
  diagnostics: MarkdownDiagnostic[]
}

/**
 * Encode the current document as `target`. Lossy targets warn; they never refuse. Every
 * input (`docx`, `document`, `styles`) is read before the first await, so a capture's
 * snapshot holds the document as it was asked for.
 */
export async function encodeDocsAs(
  target: DocsFormat,
  input: Pick<DocsEncodeInput, 'title'> & Partial<DocsEncodeInput>,
): Promise<DocsEncoded> {
  if (isDocsFamily(target)) return repackage(await input.docx!(), target)
  if (target === 'gladdoc') {
    // the body read now, before anything is awaited (snapshot first); the codec loads only
    // then (docs/spec/gladdoc.md)
    const docx = input.docx!()
    const { docxToGladdocBytes } = await import('./gladdoc-format')
    return { bytes: docxToGladdocBytes(await docx), diagnostics: [] }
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
  if (target === 'txt') return plainText(document)
  const markdown = await lossyMarkdown(document, input.styles?.())
  if (target === 'md') return markdown
  const { markdownToHtml } = await import('@gladoffice/markdown-docx')
  const html = await markdownToHtml(new TextDecoder().decode(markdown.bytes), input.title)
  return { bytes: new TextEncoder().encode(html), diagnostics: markdown.diagnostics }
}

async function lossyMarkdown(document: JSONContent, styles?: StyleMap): Promise<DocsEncoded> {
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
    { lossy: true, styles },
  )
  if (!exported.ok) {
    const details = exported.diagnostics.map((item) => item.code).join(', ')
    throw new DocsFormatError(`Markdown conversion failed: ${details}`, 'appDocsConversionFailed', {
      details,
    })
  }
  return { bytes: exported.bytes, diagnostics: exported.diagnostics }
}

/** The text of each block, table cells separated by tabs, without tracked deletions. */
function plainText(document: JSONContent): DocsEncoded {
  let formatted = false
  const text = (node: JSONContent): string => {
    if (node.type === 'text') {
      if (node.marks?.length) formatted = true
      return node.marks?.some((mark) => mark.type === 'del') ? '' : (node.text ?? '')
    }
    if (node.type === 'hardBreak') return '\n'
    formatted = true
    return inline(node)
  }
  const inline = (node: JSONContent) => (node.content ?? []).map(text).join('')
  const lines = (document.content ?? []).flatMap((block): string[] => {
    if (block.type === 'docParagraph') return [inline(block)]
    formatted = true
    if (block.type === 'docTable')
      return (block.content ?? []).map((row) =>
        (row.content ?? []).map((cell) => (cell.content ?? []).map(inline).join(' ')).join('\t'),
      )
    return [inline(block)]
  })
  return {
    bytes: new TextEncoder().encode(lines.join('\n') + '\n'),
    diagnostics: formatted
      ? [{ code: 'plain-text-formatting', path: 'doc', severity: 'warning' }]
      : [],
  }
}

/**
 * A Word package as another family: the main content type changes, and a family
 * without macros loses the VBA project, its relationships and content types (the one
 * `dropMacros` Sheets and the CLI use too, docs/spec/gladsheet.md, Macros).
 */
async function repackage(source: Uint8Array, target: DocsFamily): Promise<DocsEncoded> {
  const diagnostics: MarkdownDiagnostic[] = []
  let bytes = source
  if (!macroFormats.has(target)) {
    const { dropMacros, hasMacros } = await import('@gladoffice/ooxml-repair')
    if (hasMacros(source)) {
      bytes = await dropMacros(source)
      diagnostics.push({ code: 'macros-removed', path: 'word/vbaProject.bin', severity: 'warning' })
    }
  }
  const zip = await JSZip.loadAsync(bytes)
  const types = await xmlPart(zip, '[Content_Types].xml')
  const overrides = [...types.document.getElementsByTagNameNS('*', 'Override')]
  const main = overrides.find((node) => node.getAttribute('PartName') === '/word/document.xml')
  if (!main) throw new DocsFormatError('The document has no main part.', 'appDocsInvalidPackage')
  const changed = main.getAttribute('ContentType') !== docsMainContentType(target)
  main.setAttribute('ContentType', docsMainContentType(target))
  if (!changed) return { bytes, diagnostics }
  zip.file('[Content_Types].xml', types.serialize())
  return {
    bytes: await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }),
    diagnostics,
  }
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

/**
 * The capture of a Save As in another format: the shell reopens the tab on the saved file
 * or writes a copy, so the notes (`warning` for the encoder's diagnostics, `unprotected` for
 * a target that cannot keep the password) travel with it and the shell shows them.
 */
export async function saveAsCapture(
  encoded: DocsEncoded,
  file: { id: string; name: string; target: DocsFormat },
  options: {
    encrypt?: (bytes: Uint8Array) => Promise<Uint8Array>
    warning: (diagnostics: MarkdownDiagnostic[]) => string
    unprotected: () => string
  },
): Promise<OfficeFile & { notices?: string[] }> {
  const notes = encoded.diagnostics.length ? [options.warning(encoded.diagnostics)] : []
  let bytes = encoded.bytes
  if (options.encrypt && isDocsFamily(file.target)) bytes = await options.encrypt(bytes)
  else if (options.encrypt) notes.push(options.unprotected())
  return {
    id: file.id,
    name: file.name,
    bytes: bytes.slice(),
    mimeType: docsMimeType(file.target),
    lastModified: Date.now(),
    ...(notes.length ? { notices: notes } : {}),
  }
}
