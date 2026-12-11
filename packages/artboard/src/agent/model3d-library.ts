// SPDX-License-Identifier: Apache-2.0
// The in-app agent's library models (docs/spec/video.md, 12, Outside agents): an addModel3d
// whose src is `model:<id>` gets the library's GLB from our own origin before the batch runs,
// as a template's library models do (utils/inlineImages.ts). One that cannot be loaded keeps
// its src, and the op's own refusal names it.
import { toBase64 } from '@gladoffice/platform/base64'
import { modelRefId } from '../template-rules/model-sources.mjs'

const isLibraryModel = (op: unknown): op is { op: 'addModel3d'; src: string } => {
  const o = op as { op?: unknown; src?: unknown } | null
  return o?.op === 'addModel3d' && /^[a-z0-9][a-z0-9-]*$/.test(modelRefId(o.src) ?? '')
}

/** whether a batch names a library model */
export const namesLibraryModel = (ops: readonly unknown[]) => ops.some(isLibraryModel)

/** the batch with each library model's src as its GLB data URL */
export async function inlineLibraryModelOps(
  ops: readonly unknown[],
  fetchImpl: typeof fetch = fetch,
): Promise<unknown[]> {
  const { modelUrl } = await import('@gladoffice/model-library/files')
  return Promise.all(
    ops.map(async (op) => {
      if (!isLibraryModel(op)) return op
      try {
        const res = await fetchImpl(modelUrl({ file: `models/${modelRefId(op.src)}.glb` }))
        if (!res.ok) return op
        const bytes = new Uint8Array(await res.arrayBuffer())
        return { ...op, src: `data:model/gltf-binary;base64,${toBase64(bytes)}` }
      } catch {
        return op
      }
    }),
  )
}
