// SPDX-License-Identifier: Apache-2.0
import { inflateRawWithinCap, readVerifiedZipDirectory } from '@gladoffice/zip-gate'

/**
 * The bytes of a zip part of a docx file as base64, null if the part doesn't exist.
 *
 * Upstream's readDocxPartBase64 is in patch.ts: Docs reads parts at its first open, and an
 * import from patch.ts would bring the whole save with it, JSZip its 27 KB
 * (docs/spec/quality.md, Budgets).
 */
export async function docxPartBase64(docxBytes: Uint8Array, path: string): Promise<string | null> {
  try {
    // the gate's own `name` is Latin-1; a Chinese Word gives a chart's workbook a Chinese name
    const named = new TextDecoder()
    const part = (await readVerifiedZipDirectory(docxBytes)).find(
      (entry) => named.decode(entry.rawName) === path,
    )
    if (!part) return null
    const raw = docxBytes.subarray(part.dataStart, part.dataStart + part.csize)
    const bytes = part.method === 0 ? raw : await inflateRawWithinCap(raw, part.usize)
    if (!bytes) return null
    let binary = ''
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
    return btoa(binary)
  } catch {
    return null
  }
}
