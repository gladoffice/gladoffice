// SPDX-License-Identifier: Apache-2.0
import { loadDocxZip } from '../zip-load'

/**
 * The bytes of a zip part of a docx file as base64, null if the part doesn't exist.
 *
 * Upstream's readDocxPartBase64 is in patch.ts: Docs reads parts at its first open, and an
 * import from patch.ts would bring the whole save with it (docs/spec/quality.md, Budgets).
 */
export async function docxPartBase64(docxBytes: Uint8Array, path: string): Promise<string | null> {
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
