// SPDX-License-Identifier: Apache-2.0
// EOT framing and PPTX font relationships (docs/spec/pptx-embedded-fonts.md).
import { XMLParser } from 'fast-xml-parser'
import type { PackageArchive } from '@gladoffice/pptx-engine'
import type { FontEmbedSetting } from '@gladoffice/platform/font-embed'
import { decodeMtx } from './mtx'
import { partPath } from '@gladoffice/platform/part-path'

export interface EmbeddedFont {
  family: string
  bold: boolean
  italic: boolean
  /** Independent, single-face sfnt bytes for temporary font registration. */
  bytes: Uint8Array
}

const COMPRESSED = 0x00000004
const XOR = 0x10000000
const VERSIONS = new Set([0x00010000, 0x00020001, 0x00020002])
const SFNT_SIGNATURES = new Set([0x00010000, 0x74727565, 0x4f54544f])

/** Check the directory before returning bytes to the caller's font sanitizer. */
function isSfnt(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (!SFNT_SIGNATURES.has(view.getUint32(0))) return false
  const count = view.getUint16(4)
  const end = 12 + count * 16
  if (!count || end > bytes.length) return false
  for (let record = 12; record < end; record += 16) {
    const offset = view.getUint32(record + 8)
    const length = view.getUint32(record + 12)
    if (offset > bytes.length || length > bytes.length - offset) return false
    if (length && offset < end) return false
  }
  return true
}

/** Unwrap a supported EOT or bare single-face font; malformed data never escapes. */
export function decodeEmbeddedFont(bytes: Uint8Array): Uint8Array | null {
  if (isSfnt(bytes)) return new Uint8Array(bytes)
  if (bytes.length < 80) return null
  try {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const size = view.getUint32(0, true)
    const fontSize = view.getUint32(4, true)
    const version = view.getUint32(8, true)
    const flags = view.getUint32(12, true)
    if (
      size !== bytes.length ||
      !fontSize ||
      fontSize > size - 80 ||
      !VERSIONS.has(version) ||
      view.getUint16(34, true) !== 0x504c
    )
      return null

    const fontStart = size - fontSize
    let cursor = 80
    const take = (length: number): Uint8Array => {
      if (length > fontStart - cursor) throw new RangeError('Truncated EOT header')
      const start = cursor
      cursor += length
      return bytes.subarray(start, cursor)
    }
    const word = () => {
      const start = cursor
      take(2)
      return view.getUint16(start, true)
    }
    const dword = () => {
      const start = cursor
      take(4)
      return view.getUint32(start, true)
    }
    const padding = () => {
      if (word() !== 0) throw new Error('Invalid EOT padding')
    }
    const string = () => {
      padding()
      const length = word()
      if (length % 2) throw new Error('Invalid EOT UTF-16 length')
      return take(length)
    }
    // Family, style, version and full name; each has its own padding and byte count.
    for (let i = 0; i < 4; i++) string()
    const root = version >= 0x00020001 ? string() : new Uint8Array()
    if (version === 0x00020002) {
      const checksum = (root.reduce((sum, b) => sum + b, 0) ^ 0x50475342) >>> 0
      if (dword() !== checksum) return null
      dword() // EUDC code page
      padding()
      take(word()) // Reserved signature
      dword() // EUDC processing flags
      take(dword()) // The optional EUDC font is distinct from the primary face.
    }
    if (cursor !== fontStart) return null
    let font: Uint8Array = new Uint8Array(bytes.subarray(fontStart))
    if (flags & XOR) for (let i = 0; i < font.length; i++) font[i] ^= 0x50
    if (flags & COMPRESSED) {
      const decoded = decodeMtx(font)
      if (!decoded) return null
      font = decoded
    }
    return isSfnt(font) ? font : null
  } catch {
    return null
  }
}

const PRESENTATION = 'ppt/presentation.xml'
const STYLES = ['regular', 'bold', 'italic', 'boldItalic'] as const
const FONT_RELS = new Set([
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/font',
  'http://purl.oclc.org/ooxml/officeDocument/relationships/font',
])
const parser = new XMLParser({
  ignoreAttributes: false,
  htmlEntities: true,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseTagValue: false,
  trimValues: false,
  isArray: (name) => name === 'embeddedFont' || name === 'property',
})

function node(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

/** Whether docProps/custom.xml records GladOffice's Used slices setting. */
export function hasPptxFontSlices(xml: string | null): boolean {
  if (!xml) return false
  try {
    const properties = node(node(parser.parse(xml)).Properties).property
    return (
      Array.isArray(properties) &&
      properties.some((property) => {
        const { '@_name': name, lpwstr } = node(property)
        return (
          name === 'GladOfficeFontScope' &&
          (lpwstr === 'slices' || node(lpwstr)['#text'] === 'slices')
        )
      })
    )
  } catch {
    return false
  }
}

/** The declared faces with their font parts as stored (EOT or sfnt, not yet decoded). */
export function readEmbeddedFontFiles(archive: PackageArchive): EmbeddedFont[] {
  const xml = archive.readText(PRESENTATION)
  if (!xml) return []
  let entries: unknown
  try {
    const root = node(node(parser.parse(xml)).presentation)
    entries = node(root.embeddedFontLst).embeddedFont
  } catch {
    return []
  }
  if (!Array.isArray(entries)) return []
  const relationships = archive.readRels(PRESENTATION)
  const fonts: EmbeddedFont[] = []
  for (const entry of entries) {
    const face = node(entry)
    const family = node(face.font)['@_typeface']
    if (typeof family !== 'string' || !family.trim()) continue
    for (const style of STYLES) {
      const id = node(face[style])['@_id']
      if (typeof id !== 'string') continue
      const rel = relationships.get(id)
      if (
        !rel ||
        !FONT_RELS.has(rel.type) ||
        (rel.targetMode && rel.targetMode.toLowerCase() !== 'internal')
      )
        continue
      const path = partPath(PRESENTATION, rel.target)
      const bytes = path ? archive.readBytes(path) : null
      if (bytes)
        fonts.push({
          family,
          bold: style === 'bold' || style === 'boldItalic',
          italic: style === 'italic' || style === 'boldItalic',
          bytes,
        })
    }
  }
  return fonts
}

/**
 * The deck's stored font embedding (docs/spec/font-embedding.md, 1): `embedTrueTypeFonts` and
 * `saveSubsetFonts` on `p:presentation`, GladOfficeFontScope in `docProps/custom.xml`, and
 * the families of its embedded font list. Undefined for a deck that says nothing of embedding.
 */
export function readFontEmbedding(
  archive: PackageArchive,
): (FontEmbedSetting & { families: string[] }) | undefined {
  const xml = archive.readText(PRESENTATION)
  if (!xml) return undefined
  let root: Record<string, unknown>
  try {
    root = node(node(parser.parse(xml)).presentation)
  } catch {
    return undefined
  }
  const on = (value: unknown) => value === '1' || value === 'true'
  const families = [...new Set(readEmbeddedFontFiles(archive).map((font) => font.family))]
  const embed = on(root['@_embedTrueTypeFonts'])
  if (!embed && !families.length) return undefined
  const slices = hasPptxFontSlices(archive.readText('docProps/custom.xml'))
  return {
    embed: true,
    scope: slices ? 'slices' : on(root['@_saveSubsetFonts']) ? 'characters' : 'font',
    families,
  }
}

/** Decode each face independently so one bad font cannot hide the others. */
export function decodeEmbeddedFonts(files: EmbeddedFont[]): EmbeddedFont[] {
  return files.flatMap((file) => {
    const bytes = decodeEmbeddedFont(file.bytes)
    return bytes ? [{ ...file, bytes }] : []
  })
}

export const readEmbeddedFonts = (archive: PackageArchive): EmbeddedFont[] =>
  decodeEmbeddedFonts(readEmbeddedFontFiles(archive))
