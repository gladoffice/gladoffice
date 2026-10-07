// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: isolate browser-safe OOXML processing from native I/O.
import { buildZip, invalidateSaveSnapshot, type OpenedPptx } from './core'
export async function savePptxToFile(opened: OpenedPptx, filePath: string): Promise<void> {
  const { createWriteStream } = await import('node:fs')
  const { pipeline } = await import('node:stream/promises')
  const source = buildZip(opened).generateNodeStream({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    streamFiles: true,
  })
  try {
    await pipeline(source, createWriteStream(filePath))
  } catch (err) {
    invalidateSaveSnapshot(opened)
    throw err
  }
}

