// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import JSZip from 'jszip'
import {
  assertDeclaredSizesWithinLimits,
  assertZipInflatesWithinLimits,
  DEFAULT_ZIP_LIMITS,
  readCentralDirectory,
  type CentralEntry,
} from '@gladoffice/zip-gate'
import { needsOoxmlNormalization, normalizeOoxmlXml } from './ooxml-normalize'

// Re-exported for the engine's public API (index.ts) and the CLI's pre-open
// check: the implementations live in @gladoffice/zip-gate so the pptx engine
// and the attachment parsers share one metered-inflation gate (see #759).
export {
  assertDeclaredSizesWithinLimits,
  assertZipInflatesWithinLimits,
  type DeclaredPart,
  type ZipLimits,
} from '@gladoffice/zip-gate'
export { DEFAULT_ZIP_LIMITS as DOCX_ZIP_LIMITS } from '@gladoffice/zip-gate'

const UNICODE_PATH_ID = 0x7075

/**
 * Word resolves docx parts by the zip header file names and ignores Info-ZIP
 * Unicode Path (0x7075) extra fields; JSZip honors them, so a crc-valid but
 * conflicting field can shadow word/document.xml with another entry's bytes
 * (POI's unicode-path corpus). Blank the field id in the central directory so
 * JSZip falls back to the header names. Returns the input when nothing to do.
 */
function neutralizeUnicodePathFields(bytes: Uint8Array, entries: CentralEntry[]): Uint8Array {
  let out: Uint8Array | null = null
  for (const { extra } of entries) {
    const view = new DataView(extra.buffer, extra.byteOffset, extra.byteLength)
    for (let at = 0; at + 4 <= extra.length;) {
      const fieldId = view.getUint16(at, true)
      const length = view.getUint16(at + 2, true)
      if (fieldId === UNICODE_PATH_ID) {
        out ??= new Uint8Array(bytes)
        const offset = extra.byteOffset - bytes.byteOffset + at
        out.fill(0xff, offset, offset + 2)
      }
      at += 4 + length
    }
  }
  if (!out) return bytes
  // Consumers of the original file must see the same part data as the metered copy.
  const directoryStart = entries[0]!.header.byteOffset - bytes.byteOffset
  if (entries.some((entry) => entry.dataStart + entry.csize > directoryStart))
    throw new Error('zip: part data overlaps the directory containing a Unicode Path field')
  return out
}

/**
 * Cheap fast path: reject zip bombs using the uncompressed sizes the central
 * directory declares (JSZip keeps them in the lazy `_data` compressed object).
 *
 * Advisory only — it costs nothing when the archive tells the truth and nothing
 * at all when it lies. `assertZipInflatesWithinLimits` is the gate that holds
 * against a forged declaration.
 */
export function assertZipWithinLimits(zip: JSZip): void {
  const files = Object.values(zip.files).filter((f) => !f.dir)
  assertDeclaredSizesWithinLimits(
    files.map((file) => ({
      name: file.name,
      usize:
        (file as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0,
    })),
  )
}

// The gate parts carry the strict / non-canonical-prefix markers whenever the
// package needs normalizing (strict packages are strict in document.xml and
// their rels; prefix oddities live in document.xml).
const NORMALIZE_GATE_PARTS = ['word/document.xml', 'word/_rels/document.xml.rels', '_rels/.rels']

/**
 * ISO Strict OOXML and non-canonical namespace prefixes are normalized here,
 * at the single zip entry point, so parseDocx offsets and saveDocx patches
 * operate on identical part text (and saved packages come out transitional).
 */
async function normalizeOoxmlParts(zip: JSZip): Promise<void> {
  let needed = false
  for (const path of NORMALIZE_GATE_PARTS) {
    const file = zip.file(path)
    if (file && needsOoxmlNormalization(await file.async('string'))) {
      needed = true
      break
    }
  }
  if (!needed) return
  for (const file of Object.values(zip.files)) {
    if (file.dir || !/\.(xml|rels)$/i.test(file.name)) continue
    const xml = await file.async('string')
    if (needsOoxmlNormalization(xml)) zip.file(file.name, normalizeOoxmlXml(xml))
  }
}

/** Load a docx/zip resolving part names the way Word does. */
export async function loadDocxZip(bytes: Uint8Array): Promise<JSZip> {
  const entries = readCentralDirectory(bytes, DEFAULT_ZIP_LIMITS.maxParts)
  assertDeclaredSizesWithinLimits(entries)
  const prepared = neutralizeUnicodePathFields(bytes, entries)
  // JSZip must see the exact bytes that passed the gate, including any rewritten fields.
  await assertZipInflatesWithinLimits(prepared)
  const zip = await JSZip.loadAsync(prepared)
  assertZipWithinLimits(zip)
  await normalizeOoxmlParts(zip)
  return zip
}

/**
 * Read the raw base64 bytes of a zip part from a docx file.
 * Returns null if the part doesn't exist.
 *
 * Here and not in patch.ts: Docs reads parts at its first open, and an import from patch.ts
 * would bring the whole save with it (docs/spec/quality.md, Budgets).
 */
export async function readDocxPartBase64(
  docxBytes: Uint8Array,
  path: string,
): Promise<string | null> {
  try {
    const zip = await loadDocxZip(docxBytes)
    const file = zip.file(path)
    if (!file) return null
    const bytes = await file.async('uint8array')
    let binary = ''
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
    return btoa(binary)
  } catch {
    return null
  }
}
