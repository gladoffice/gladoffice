// SPDX-License-Identifier: Apache-2.0
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { fromBase64 } from '@gladoffice/platform/base64'
import type { resolveTarget } from '@gladoffice/ooxml-repair/opc'
import { readDocxPartBase64 } from '@gladoffice/docx-engine'
import { PartTooLargeError, assertXmlPartsWithinLimit } from '@gladoffice/platform/zip-parts'
import { isGladdocPackage } from '@gladoffice/platform/zip-head'
import type { StringKey } from '@gladoffice/docs-core/i18n/locale'
import type { MarkdownDiagnostic } from '../renderer/markdown-files'

/** A format error the entry shows in the UI language; the message stays English for logs. */
export class DocsFormatError extends Error {
  constructor(
    message: string,
    readonly key: StringKey,
    readonly params: Record<string, string> = {},
  ) {
    super(message)
    this.name = 'DocsFormatError'
  }
}

export type DocsFamily = 'docx' | 'docm' | 'dotx' | 'dotm'
export type DocsLegacyFormat = 'doc' | 'odt' | 'rtf'
/** What the converter turns into DOCX: the legacy formats, and Apple Pages, which only opens. */
export type DocsImportFormat = DocsLegacyFormat | 'pages'
/** Apple Pages opens through the converter as a new Word copy (docs/spec/viewers.md, More formats). */
export const isPagesFile = (name: string) => /\.pages$/i.test(name)
export type DocsFormat = DocsFamily | DocsLegacyFormat | 'gladdoc' | 'txt' | 'md' | 'html'
const mimeTypes: Record<DocsFormat, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  docm: 'application/vnd.ms-word.document.macroEnabled.12',
  dotx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.template',
  dotm: 'application/vnd.ms-word.template.macroEnabled.12',
  txt: 'text/plain',
  md: 'text/markdown',
  html: 'text/html',
  doc: 'application/msword',
  odt: 'application/vnd.oasis.opendocument.text',
  rtf: 'application/rtf',
  gladdoc: 'application/vnd.gladoffice.document+zip',
}
const mainTypes: Record<DocsFamily, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
  docm: 'application/vnd.ms-word.document.macroEnabled.main+xml',
  dotx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.template.main+xml',
  dotm: 'application/vnd.ms-word.template.macroEnabledTemplate.main+xml',
}
export function docsFormatForName(name: string): DocsFormat | null {
  const extension = name.split('.').at(-1)?.toLowerCase()
  if (extension === 'markdown') return 'md'
  if (extension === 'htm') return 'html'
  return extension && Object.hasOwn(mimeTypes, extension) ? (extension as DocsFormat) : null
}
/**
 * A file's format: by its name, else a `.gladdoc` by its stored `mimetype` (a misnamed one the
 * shell sniffed; docs/spec/gladdoc.md).
 */
export const docsFormatOf = (file: { name: string; bytes: Uint8Array }): DocsFormat | null =>
  docsFormatForName(file.name) ?? (isGladdocPackage(file.bytes) ? 'gladdoc' : null)
export const docsMimeType = (format: DocsFormat): string => mimeTypes[format]
export const docsMainContentType = (format: DocsFamily): string => mainTypes[format]
export const isDocsFamily = (format: DocsFormat): format is DocsFamily =>
  Object.hasOwn(mainTypes, format)
export const isDocsLegacy = (format: DocsFormat): format is DocsLegacyFormat =>
  ['doc', 'odt', 'rtf'].includes(format)

async function readXmlPart(bytes: Uint8Array, path: string): Promise<Document | null> {
  const part = await readDocxPartBase64(bytes, path)
  if (part === null) return null
  // TextDecoder drops a UTF-8 byte-order mark, which DOMParser refuses before the prolog
  const text = new TextDecoder().decode(fromBase64(part))
  return new DOMParser().parseFromString(trustedHtml(text), 'application/xml')
}

/**
 * A Word package's main part as Word finds it: the package relationship's officeDocument
 * target (`/word/document.xml` without one), typed by its Override, else by the Default
 * for its extension. Null when the manifest is not a content-types document.
 */
function wordMainPart(
  types: Document,
  rels: Document | null = null,
  resolve?: typeof resolveTarget,
) {
  // Chromium keeps the root of a cut-off manifest and adds a parsererror inside it
  if (
    types.documentElement?.localName !== 'Types' ||
    types.getElementsByTagName('parsererror').length
  )
    return null
  const target = [...(rels?.getElementsByTagNameNS('*', 'Relationship') ?? [])]
    .find((node) => node.getAttribute('Type')?.endsWith('/officeDocument'))
    ?.getAttribute('Target')
  const path = `/${target && resolve ? resolve('_rels/.rels', target) : 'word/document.xml'}`
  const override =
    [...types.getElementsByTagNameNS('*', 'Override')].find(
      (node) => node.getAttribute('PartName')?.toLowerCase() === path.toLowerCase(),
    ) ?? null
  const extension = path.split('.').at(-1)?.toLowerCase()
  const fallback = [...types.getElementsByTagNameNS('*', 'Default')].find(
    (node) => node.getAttribute('Extension')?.toLowerCase() === extension,
  )
  return {
    path,
    override,
    contentType: (override ?? fallback)?.getAttribute('ContentType') ?? null,
  }
}

/**
 * The engine owns ZIP reading and its limits; this adapter never rewrites an archive.
 * Only the content types are read: the editor parses the body once, in its worker.
 */
export async function validateDocsFamily(bytes: Uint8Array, format: DocsFamily): Promise<void> {
  // Retain the established zero-byte DOCX -> blank document behavior.
  if (!bytes.length && format === 'docx') return
  // an XML part the parse worker could not hold (docs/spec/quality.md, Malformed files)
  try {
    assertXmlPartsWithinLimit(bytes)
  } catch (error) {
    if (!(error instanceof PartTooLargeError)) throw error
    throw Object.assign(
      new DocsFormatError(error.message, 'appDocsPartTooLarge', {
        limit: String(error.limit / 1024 / 1024),
      }),
      { cause: error },
    )
  }
  let main: ReturnType<typeof wordMainPart>
  try {
    const types = await readXmlPart(bytes, '[Content_Types].xml')
    main = types && wordMainPart(types)
    // each read verifies the whole archive: the relationships only when the usual part is
    // untyped, and their resolver loads only then (Docs first-open size budget)
    if (types && main && !main.override) {
      const { resolveTarget } = await import('@gladoffice/ooxml-repair/opc')
      main = wordMainPart(types, await readXmlPart(bytes, '_rels/.rels'), resolveTarget)
    }
  } catch (error) {
    throw Object.assign(
      new DocsFormatError('The Word package cannot be read.', 'appDocsInvalidPackage'),
      { cause: error },
    )
  }
  if (!main)
    throw new DocsFormatError('The Word package has no main document.', 'appDocsInvalidPackage')
  // a generic XML type (a Default for .xml) names no family, so it cannot conflict
  const type = main.contentType
  if (type && type !== 'application/xml' && type !== mainTypes[format])
    throw new DocsFormatError(
      `The ${format} filename does not match the document content type.`,
      'appDocsFormatMismatch',
      { format },
    )
}

export interface DocsConversionRequest {
  direction: 'import' | 'export'
  format: DocsImportFormat
  bytes: Uint8Array
  signal?: AbortSignal
  isCurrent?(): boolean
  /** the converter's phase: downloading itself, starting, converting */
  onProgress?(phase: 'download' | 'start' | 'convert', fraction?: number): void
}
export interface DocsConversionResult {
  bytes: Uint8Array
  diagnostics: MarkdownDiagnostic[]
}
/** Consumer contract; `docs-converter.ts` adapts the office converter package to it. */
export interface DocsLegacyConverter {
  convert(request: Omit<DocsConversionRequest, 'isCurrent'>): Promise<DocsConversionResult>
  /** whether Save As can offer this format; omitted = yes */
  canExport?(format: DocsLegacyFormat): boolean
  /** settles once `canExport` knows its answers; the editor mounts after it */
  ready?: Promise<void>
}
/** This build has no converter for the format; the editor says so in the user's language. */
export class DocsConverterUnavailableError extends Error {
  constructor(options?: ErrorOptions) {
    super('The document converter is unavailable in this build.', options)
    this.name = 'DocsConverterUnavailableError'
  }
}
export async function convertLegacyDocs(
  request: DocsConversionRequest,
  converter?: DocsLegacyConverter,
): Promise<DocsConversionResult> {
  const guard = () => {
    if (request.signal?.aborted || request.isCurrent?.() === false)
      throw new DOMException('The document conversion was cancelled or superseded.', 'AbortError')
  }
  guard()
  if (!converter) throw new DocsConverterUnavailableError()
  let result: DocsConversionResult
  try {
    result = await converter.convert({
      direction: request.direction,
      format: request.format,
      bytes: request.bytes.slice(),
      signal: request.signal,
      ...(request.onProgress ? { onProgress: request.onProgress } : {}),
    })
  } catch (error) {
    guard()
    throw error
  }
  guard()
  if (result.diagnostics.some((item) => item.severity === 'error')) {
    const details = result.diagnostics.map((item) => item.code).join(', ')
    throw new DocsFormatError(`Document conversion failed: ${details}`, 'appDocsConversionFailed', {
      details,
    })
  }
  const target = request.direction === 'import' ? 'docx' : request.format
  const badOutput = () =>
    new DocsFormatError(
      `The converter returned no usable ${target}.`,
      'appDocsConverterBadOutput',
      {
        format: target,
      },
    )
  if (!result.bytes.length) throw badOutput()
  if (request.direction === 'import') await validateDocsFamily(result.bytes, 'docx')
  else if (request.format === 'rtf') {
    if (!new TextDecoder().decode(result.bytes.subarray(0, 16)).startsWith('{\\rtf'))
      throw badOutput()
  } else if (request.format === 'doc') {
    if (
      ![0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every(
        (value, index) => result.bytes[index] === value,
      )
    )
      throw badOutput()
  } else {
    const mime = await readDocxPartBase64(result.bytes, 'mimetype')
    if (!mime || atob(mime) !== mimeTypes.odt) throw badOutput()
  }
  guard()
  return {
    bytes: result.bytes.slice(),
    diagnostics: result.diagnostics.map((item) => ({ ...item })),
  }
}
