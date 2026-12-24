// SPDX-License-Identifier: Apache-2.0
import type { ParsedDocFull } from '@gladoffice/docx-engine'
import { readDocxFontEmbedding } from '@gladoffice/docs-core/font-embed/docx'
import type { CallContext } from '@gladoffice/platform/timed-worker'
import { runDocxBuild, type DocxBuildResult, type PostedDocxBuild } from './docx-build-jobs'
import type { OpenedFontEmbedding } from './font-embed-save'

const PARSED_CACHE_SIZE = 3
/** thrown out of the field check: the page counts what the document gained, as that takes the
 * editor's converter, which this worker does not load */
const ASK_ADDED_FIELDS = Symbol('added-fields')

export function createDocxBuildHandler() {
  const cache = new Map<number, { parsed: ParsedDocFull; fontEmbedding?: OpenedFontEmbedding }>()
  return async (request: PostedDocxBuild, call: CallContext): Promise<DocxBuildResult> => {
    const { parsedId, parsed: incoming, addedFields, ...input } = request
    let entry = cache.get(parsedId)
    if (incoming) {
      entry = { parsed: incoming }
      cache.set(parsedId, entry)
      if (cache.size > PARSED_CACHE_SIZE) cache.delete(cache.keys().next().value!)
    }
    if (!entry) return { kind: 'missing' }
    const { parsed } = entry
    let saved: Uint8Array
    try {
      saved = await runDocxBuild({
        ...input,
        parsed,
        addedFields: () => {
          if (addedFields === undefined) throw ASK_ADDED_FIELDS
          return addedFields
        },
      })
    } catch (error) {
      if (error === ASK_ADDED_FIELDS) return { kind: 'added-fields' }
      throw error
    }
    // An unchanged package can still be the cache's source bytes.
    const bytes = saved.buffer === parsed.internal.originalBytes.buffer ? saved.slice() : saved
    const fontEmbedding = (entry.fontEmbedding ??= readDocxFontEmbedding(
      parsed.internal.originalBytes,
    ))
    call.transfer([bytes.buffer as ArrayBuffer])
    return { kind: 'built', bytes, fontEmbedding }
  }
}
