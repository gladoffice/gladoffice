// SPDX-License-Identifier: Apache-2.0
import type { ParsedDocFull } from '@gladoffice/docx-engine'
import { createTimedWorker } from '@gladoffice/platform/timed-worker'
import { yieldToMain } from '@gladoffice/platform/yield-to-main'
import { snapshotDocxBuildInput } from './docx-build-input.svelte'
import type { OpenedFontEmbedding } from './font-embed-save'
// static, as saveDocx and the 3D pass were in file-actions: no lazy chunk of its own
import {
  runDocxBuild,
  type DocxBuildRequest,
  type DocxBuildResult,
  type PostedDocxBuild,
} from './docx-build-jobs'

const documents = new WeakMap<ParsedDocFull, { id: number; generation?: number }>()
let nextId = 0
let generation = 0
const worker = createTimedWorker<PostedDocxBuild, DocxBuildResult | null>({
  create: () => {
    const instance = new Worker(new URL('./docx-build.worker.ts', import.meta.url), {
      type: 'module',
    })
    generation++
    return instance
  },
  // If loading fails, the caller still holds the parsed document for the inline build.
  inline: () => null,
})

const buildInline = async (request: DocxBuildRequest) => ({ bytes: await runDocxBuild(request) })

/** `signal`: a recovery copy's, which a Save stops (recovery-stop.ts) */
export async function buildDocxOffThread(
  request: DocxBuildRequest,
  signal?: AbortSignal,
): Promise<{ bytes: Uint8Array; fontEmbedding?: OpenedFontEmbedding }> {
  if (typeof Worker === 'undefined' || typeof document === 'undefined') return buildInline(request)

  const { parsed, addedFields, ...input } = request
  const plain = snapshotDocxBuildInput(input)
  let entry = documents.get(parsed)
  if (!entry) {
    entry = { id: ++nextId }
    documents.set(parsed, entry)
  }
  const posted: PostedDocxBuild = { ...plain, parsedId: entry.id }
  const sendParsed = () => {
    const result = worker.run({ ...posted, parsed }, { signal })
    entry.generation = generation
    return result
  }
  const send = async () => {
    const result = await (entry.generation === generation
      ? worker.run(posted, { signal })
      : sendParsed())
    return result?.kind === 'missing' ? sendParsed() : result
  }

  let result = await send()
  if (result?.kind === 'added-fields') {
    await yieldToMain()
    posted.addedFields = addedFields()
    result = await send()
  }
  if (!result) return buildInline({ ...plain, parsed, addedFields })
  if (result.kind !== 'built') throw new Error('The save worker did not receive the document.')
  return { bytes: result.bytes, fontEmbedding: result.fontEmbedding }
}
