// SPDX-License-Identifier: Apache-2.0
import { packStrings } from '@gladoffice/platform/shared-strings'
import type { CallContext } from '@gladoffice/platform/timed-worker'
import { PartTooLargeError } from '@gladoffice/platform/zip-parts'
import { decodeEmbeddedFonts, type EmbeddedFont } from './embedded-fonts'
import { importPptx, importPptxWithPictures, type ImportOptions } from './import'
import { applyRaster, type DeferredPicture } from './import-pictures'
import { rasterizeOnPage } from './import-raster'

export interface ImportRequest {
  bytes: Uint8Array
  name?: string
}

export type ImportResult = Awaited<ReturnType<typeof importPptx>>
export type ImportProgress = [n: number, count: number]

export type ImportReply =
  | { imported: ImportResult; deferred: DeferredPicture[] }
  | { xmlLimit: Pick<PartTooLargeError, 'part' | 'bytes' | 'limit'> }

function options({ name }: ImportRequest, call: CallContext): ImportOptions {
  return {
    ...(name === undefined ? {} : { name }),
    decodeFonts: async (files) => decodeEmbeddedFonts(files),
    progress: (n, count) => call.progress([n, count] satisfies ImportProgress),
    // no slide yet: a large deck that is still being parsed is not a quiet one
    parsed: () => call.progress([0, 0] satisfies ImportProgress),
  }
}

export async function runImportInline(
  request: ImportRequest,
  call: CallContext,
): Promise<ImportReply> {
  const imported = await importPptx(request.bytes, {
    ...options(request, call),
    rasterize: rasterizeOnPage,
  })
  return { imported, deferred: [] }
}

/**
 * TIFF here; a metafile on the page once the deck is back: its text is drawn with the
 * fonts the page has registered, which a worker's canvas does not have.
 */
async function rasterizeInWorker(bytes: Uint8Array, ext: string): Promise<string | null> {
  if (!/^tiff?$/.test(ext)) return null
  const { tiffToDataUrlAsync } = await import('@gladoffice/docx-engine/tiff')
  return tiffToDataUrlAsync(bytes)
}

function fontBuffers(fonts: EmbeddedFont[]): ArrayBuffer[] {
  const buffers = new Set<ArrayBuffer>()
  for (const font of fonts) {
    const { buffer, byteOffset, byteLength } = font.bytes
    if (
      buffer instanceof ArrayBuffer &&
      !byteOffset &&
      byteLength === buffer.byteLength &&
      !buffers.has(buffer)
    ) {
      buffers.add(buffer)
    } else {
      const copy = new Uint8Array(font.bytes)
      font.bytes = copy
      buffers.add(copy.buffer)
    }
  }
  return [...buffers]
}

export async function runImportJob(
  request: ImportRequest,
  call: CallContext,
): Promise<ImportReply> {
  const deferred: DeferredPicture[] = []
  const buffers: ArrayBuffer[] = []
  try {
    const imported = await importPptxWithPictures(
      request.bytes,
      options(request, call),
      async (pictures, report) => {
        // a file used on many slides is drawn, or sent to the page, once
        const done = new Map<Uint8Array, { url: string | null; copy?: Uint8Array<ArrayBuffer> }>()
        for (const { bytes, ext, target, context } of pictures) {
          const data = bytes()
          let drawn = data && done.get(data)
          if (data && !drawn) {
            const url = await rasterizeInWorker(data, ext)
            drawn = url ? { url } : { url, copy: new Uint8Array(data) }
            if (drawn.copy) buffers.push(drawn.copy.buffer)
            done.set(data, drawn)
          }
          if (drawn?.url) {
            applyRaster(target, drawn.url)
            continue
          }
          // Keep all misses in picture order, including a missing part, for the report.
          applyRaster(target, `gladoffice-pptx-raster:${deferred.length}`)
          deferred.push({
            target,
            ext,
            bytes: drawn?.copy,
            slide: context.report === report ? context.index : undefined,
          })
        }
      },
    )
    call.transfer([...buffers, ...fontBuffers(imported.fonts)])
    return packStrings({ imported, deferred })
  } catch (error) {
    // The editor localizes this error using its limit, which timed-worker cannot carry.
    if (error instanceof PartTooLargeError) {
      const { part, bytes, limit } = error
      return { xmlLimit: { part, bytes, limit } }
    }
    throw error
  }
}
