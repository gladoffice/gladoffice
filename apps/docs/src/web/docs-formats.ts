// SPDX-License-Identifier: Apache-2.0
import { parseDocx, readDocxPartBase64 } from '@gladoffice/docx-engine'
import type { MarkdownDiagnostic } from '../renderer/markdown-files'

export type DocsFamily = 'docx' | 'docm' | 'dotx' | 'dotm'
export type DocsLegacyFormat = 'doc' | 'odt' | 'rtf'
export type DocsFormat = DocsFamily | DocsLegacyFormat | 'txt' | 'md' | 'html'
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
export const docsMimeType = (format: DocsFormat): string => mimeTypes[format]
export const docsMainContentType = (format: DocsFamily): string => mainTypes[format]
export const isDocsFamily = (format: DocsFormat): format is DocsFamily =>
  Object.hasOwn(mainTypes, format)
export const isDocsLegacy = (format: DocsFormat): format is DocsLegacyFormat =>
  ['doc', 'odt', 'rtf'].includes(format)

/** The engine owns ZIP reading and its limits; this adapter never rewrites an archive. */
export async function validateDocsFamily(bytes: Uint8Array, format: DocsFamily): Promise<void> {
  // Retain the established zero-byte DOCX -> blank document behavior.
  if (!bytes.length && format === 'docx') return
  await parseDocx(bytes)
  const part = await readDocxPartBase64(bytes, '[Content_Types].xml')
  const xml = new DOMParser().parseFromString(part ? atob(part) : '', 'application/xml')
  const main = [...xml.getElementsByTagNameNS('*', 'Override')].find(
    (node) => node.getAttribute('PartName') === '/word/document.xml',
  )
  if (main?.getAttribute('ContentType') !== mainTypes[format])
    throw new Error(`The ${format} filename does not match the document content type.`)
}

export interface DocsConversionRequest {
  direction: 'import' | 'export'
  format: DocsLegacyFormat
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
  if (result.diagnostics.some((item) => item.severity === 'error'))
    throw new Error(
      `Document conversion failed: ${result.diagnostics.map((item) => item.code).join(', ')}`,
    )
  if (!result.bytes.length) throw new Error('The converter returned an empty document.')
  if (request.direction === 'import') await validateDocsFamily(result.bytes, 'docx')
  else if (request.format === 'rtf') {
    if (!new TextDecoder().decode(result.bytes.subarray(0, 16)).startsWith('{\\rtf'))
      throw new Error('The converter did not return RTF bytes.')
  } else if (request.format === 'doc') {
    if (
      ![0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every(
        (value, index) => result.bytes[index] === value,
      )
    )
      throw new Error('The converter did not return a binary Word document.')
  } else {
    const mime = await readDocxPartBase64(result.bytes, 'mimetype')
    if (!mime || atob(mime) !== mimeTypes.odt)
      throw new Error('The converter did not return ODT bytes.')
  }
  guard()
  return {
    bytes: result.bytes.slice(),
    diagnostics: result.diagnostics.map((item) => ({ ...item })),
  }
}
