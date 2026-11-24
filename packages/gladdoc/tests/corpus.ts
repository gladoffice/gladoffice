// SPDX-License-Identifier: Apache-2.0
// Test helper: one docx through the codec and back, checked three ways (the codec reads it,
// the normalised parts are equal, the engine's model is identical).
import { readFileSync } from 'node:fs'
import { docxToGladdoc, gladdocToDocx, packGladdoc, unpackGladdoc } from '../src/index'
import { compareDocx } from './compare'
import { engineModel } from './engine-model'

export interface CorpusResult {
  path: string
  flags: string[]
  ok: boolean
  /** where it failed: encode, decode, parts, engine-original (the engine cannot read the original: not counted), engine */
  stage: string
  detail: string
}

export function firstDiff(a: unknown, b: unknown, path = ''): string | null {
  if (JSON.stringify(a) === JSON.stringify(b)) return null
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b)
    return `${path}: ${JSON.stringify(a)?.slice(0, 200)} != ${JSON.stringify(b)?.slice(0, 200)}`
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const d = firstDiff(
      (a as Record<string, unknown>)[k],
      (b as Record<string, unknown>)[k],
      path + '/' + k,
    )
    if (d) return d
  }
  return null
}

export async function roundTrip(path: string, flags: string[] = []): Promise<CorpusResult> {
  const r = (ok: boolean, stage: string, detail = ''): CorpusResult => ({
    path,
    flags,
    ok,
    stage,
    detail,
  })
  const bytes = new Uint8Array(readFileSync(path))
  let back: Uint8Array
  try {
    const files = unpackGladdoc(packGladdoc(docxToGladdoc(bytes)))
    try {
      back = gladdocToDocx(files)
    } catch (e) {
      return r(false, 'decode', String((e as Error).message))
    }
  } catch (e) {
    const code = (e as { code?: string }).code
    // a file the codec refuses as a whole (not a docx, encrypted, malformed XML) is a refusal, not a loss
    return r(
      code === 'docx' || code === 'xml',
      code === 'docx' || code === 'xml' ? 'refused' : 'encode',
      String((e as Error).message),
    )
  }
  const cmp = compareDocx(bytes, back)
  if (cmp.diffs.length)
    return r(
      false,
      'parts',
      cmp.diffs.map((d) => `${d.kind} ${d.part} ${d.detail ?? ''}`).join('\n'),
    )
  let before: unknown
  try {
    before = await engineModel(bytes)
  } catch (e) {
    return r(true, 'engine-original', String((e as Error).message))
  }
  try {
    const d = firstDiff(before, await engineModel(back))
    return d ? r(false, 'engine', d) : r(true, 'ok')
  } catch (e) {
    return r(false, 'engine', String((e as Error).message))
  }
}

export async function runCorpus(
  files: { path: string; flags: string[] }[],
  onEach?: (r: CorpusResult, i: number) => void,
): Promise<CorpusResult[]> {
  const out: CorpusResult[] = []
  for (const [i, f] of files.entries()) {
    const res = await roundTrip(f.path, f.flags)
    out.push(res)
    onEach?.(res, i)
  }
  return out
}
