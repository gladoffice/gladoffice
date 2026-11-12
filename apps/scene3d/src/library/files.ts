// SPDX-License-Identifier: Apache-2.0
/**
 * The library's files for the browser (docs/spec/scene3d.md, Model library): a model's GLB
 * fetched with its progress, and whether the files are there at all (the models pack is
 * optional until the owner publishes it). Every URL comes from `modelUrl` and `thumbUrl`,
 * our own host.
 */
import { modelFilesBase, modelUrl, thumbUrl, type ModelEntry } from '@gladoffice/model-library'

export type Fetcher = typeof fetch

/** a URL the library gives, never another host's */
function ours(url: string): string {
  if (!url.startsWith(modelFilesBase())) throw new Error(`${url} is not a library file`)
  return url
}

/**
 * Whether the library's files are served: the first entry's thumbnail and model answer.
 * False on a 404 or a network error (a build without the models pack has no `models/`).
 */
export async function filesAvailable(
  entry: Pick<ModelEntry, 'file' | 'thumb'> | undefined,
  fetcher: Fetcher = fetch,
): Promise<boolean> {
  if (!entry) return false
  try {
    const answers = await Promise.all(
      [thumbUrl(entry), modelUrl(entry)].map((url) => fetcher(ours(url), { method: 'HEAD' })),
    )
    return answers.every((response) => response.ok)
  } catch {
    return false
  }
}

/** A model's GLB; `onProgress` gets 0 to 1 as it arrives (when the size is known). */
export async function fetchModel(
  entry: Pick<ModelEntry, 'id' | 'file' | 'bytes'>,
  onProgress: (fraction: number) => void = () => {},
  fetcher: Fetcher = fetch,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const response = await fetcher(ours(modelUrl(entry)), { signal })
  if (!response.ok) throw new Error(`${entry.id}: HTTP ${response.status}`)
  const total = Number(response.headers.get('content-length')) || entry.bytes
  const reader = response.body?.getReader()
  if (!reader) {
    const bytes = new Uint8Array(await response.arrayBuffer())
    onProgress(1)
    return bytes
  }
  const parts: Uint8Array[] = []
  let received = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
    received += value.byteLength
    if (total) onProgress(Math.min(1, received / total))
  }
  const bytes = new Uint8Array(received)
  let at = 0
  for (const part of parts) {
    bytes.set(part, at)
    at += part.byteLength
  }
  onProgress(1)
  return bytes
}
