// SPDX-License-Identifier: Apache-2.0
/**
 * 3D pictures on open and save (docs/spec/docs-model3d.md, Storage in DOCX): a package that
 * may hold a 3D model goes through docs-core's open pass before the engine parses it, and
 * the models go onto their pictures; a document with 3D pictures goes through the save pass.
 * The passes load only then, as a chunk of their own: the save Worker runs this file too, and
 * a Worker's offline parts bring their lazy imports, so the passes stay apart from the poster
 * drawing's three.js (Laziness and budgets).
 */
import { hasModel3dPictures, mayHoldModel3d } from '@gladoffice/docs-core/model3d/picture'
import type { PmDocSource } from '@gladoffice/docs-core/editor/convert'

const loadPasses = () => import('@gladoffice/docs-core/model3d/docx')

type Json = { content?: { type?: string; attrs?: Record<string, unknown> }[] }

/** the models found when a parsed document was opened, by the parsed document */
const attachers = new WeakMap<object, (json: Json) => void>()

/**
 * Bytes as the engine should parse them, and what to call with the parsed document once it
 * exists. Bytes without a 3D model come back as they are.
 */
export async function openPass(
  bytes: Uint8Array,
): Promise<{ bytes: Uint8Array; parsed(parsed: object): void }> {
  const none = { bytes, parsed: () => {} }
  if (!mayHoldModel3d(bytes)) return none
  const docx = await loadPasses()
  const pass = (() => {
    try {
      return docx.openModel3dDocx(bytes)
    } catch {
      // a package the pass cannot read: the engine reports it, or opens it as before
      return null
    }
  })()
  if (!pass) return none
  return {
    bytes: pass.bytes,
    parsed(parsed) {
      attachers.set(parsed, (json) =>
        docx.attachModel3d(json, (parsed as { blocks: never[] }).blocks, pass.found),
      )
    },
  }
}

/** the document's JSON with the 3D models of its opening put on their pictures, slice by slice */
export function withModel3d(parsed: object, source: PmDocSource): PmDocSource {
  const attach = attachers.get(parsed)
  if (!attach) return source
  return {
    size: source.size,
    nodes: (from, to) => {
      const content = source.nodes(from, to)
      attach({ content } as Json)
      return content
    },
    doc: () => {
      const doc = source.doc()
      attach(doc as Json)
      return doc
    },
  }
}

/** the saved bytes with every 3D picture written as Word's am3d:model3d */
export async function savePass(bytes: Uint8Array, json: object): Promise<Uint8Array> {
  if (!hasModel3dPictures(json as Json)) return bytes
  const { saveModel3dDocx } = await loadPasses()
  return saveModel3dDocx(bytes, json as Json)
}
