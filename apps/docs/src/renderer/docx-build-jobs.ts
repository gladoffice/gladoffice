// SPDX-License-Identifier: Apache-2.0
import {
  saveDocx,
  type ParsedDocFull,
  type SaveBlock,
  type SaveOptions,
} from '@gladoffice/docx-engine'
import type { PmNode } from '@gladoffice/docs-core/editor/convert'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import type { CallContext } from '@gladoffice/platform/timed-worker'
import { savePass } from './model3d-open'

export interface DocxBuildInput {
  saveBlocks: SaveBlock[]
  options: SaveOptions
  pmJson: PmNode
  docInfo?: DocInfo | null
}

export interface DocxBuildRequest extends DocxBuildInput {
  parsed: ParsedDocFull
}

export interface PostedDocxBuild extends DocxBuildInput {
  parsedId: number
  parsed?: ParsedDocFull
}

export type DocxBuildResult = { kind: 'built'; bytes: Uint8Array } | { kind: 'missing' }

/** The same DOCX package passes on either thread. */
export async function runDocxBuild(request: DocxBuildRequest): Promise<Uint8Array> {
  const bytes = await saveDocx(request.parsed, request.saveBlocks, request.options)
  const withModels = await savePass(bytes, request.pmJson)
  const { repairPackage } = await import('@gladoffice/ooxml-repair')
  const fixed = await repairPackage(withModels, 'docx')
  if (!request.docInfo) return fixed
  const { writeDocInfo } = await import('@gladoffice/ooxml-repair/doc-info-write')
  return writeDocInfo(fixed, 'docx', request.docInfo)
}

const PARSED_CACHE_SIZE = 3

export function createDocxBuildHandler() {
  const cache = new Map<number, ParsedDocFull>()
  return async (request: PostedDocxBuild, call: CallContext): Promise<DocxBuildResult> => {
    const { parsedId, ...input } = request
    const parsed = input.parsed ?? cache.get(parsedId)
    if (!parsed) return { kind: 'missing' }
    if (input.parsed) {
      cache.set(parsedId, parsed)
      if (cache.size > PARSED_CACHE_SIZE) cache.delete(cache.keys().next().value!)
    }
    const saved = await runDocxBuild({ ...input, parsed })
    // An unchanged package can still be the cache's source bytes.
    const bytes = saved.buffer === parsed.internal.originalBytes.buffer ? saved.slice() : saved
    call.transfer([bytes.buffer as ArrayBuffer])
    return { kind: 'built', bytes }
  }
}
