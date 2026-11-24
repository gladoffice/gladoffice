// SPDX-License-Identifier: Apache-2.0
// Test helper: one xlsx through the codec and back, checked three ways: the files pass the
// check, the round trip keeps what compare.ts reads (cells, formats, names, parts), and the
// files are a fixed point (encoding the round trip gives the same bytes).
import { readFileSync } from 'node:fs'
import { dec } from '@gladoffice/gladformat'
import {
  checkGladsheet,
  gladsheetToXlsx,
  packGladsheet,
  unpackGladsheet,
  xlsxToGladsheet,
} from '../src/index'
import { facts } from './compare'

export interface CorpusResult {
  path: string
  flags: string[]
  ok: boolean
  /** ok, refused (not an xlsx the codec reads: not a loss), encode, check, decode, facts, fixpoint, timeout */
  stage: string
  detail: string
  /** sheets kept as one raw part */
  raw: number
  ms: number
}

/** the first place two values differ, as a path and both sides */
export function firstDiff(a: unknown, b: unknown, path = ''): string | null {
  if (JSON.stringify(a) === JSON.stringify(b)) return null
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b)
    return `${path}: ${JSON.stringify(a)?.slice(0, 200)} != ${JSON.stringify(b)?.slice(0, 200)}`
  if (Array.isArray(a) && Array.isArray(b)) {
    const n = Math.max(a.length, b.length)
    for (let i = 0; i < n; i++) {
      const d = firstDiff(a[i], b[i], `${path}[${i}]`)
      if (d) return d
    }
    return null
  }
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

export function roundTrip(path: string, flags: string[] = []): CorpusResult {
  const t0 = Date.now()
  let raw = 0
  const r = (ok: boolean, stage: string, detail = ''): CorpusResult => ({
    path,
    flags,
    ok,
    stage,
    detail,
    raw,
    ms: Date.now() - t0,
  })
  const bytes = new Uint8Array(readFileSync(path))
  let files
  try {
    files = unpackGladsheet(packGladsheet(xlsxToGladsheet(bytes)))
  } catch (e) {
    const code = (e as { code?: string }).code
    // a file the codec refuses as a whole (not an xlsx, encrypted, malformed XML) is a refusal
    const refused = code === 'xlsx' || code === 'xml'
    return r(refused, refused ? 'refused' : 'encode', String((e as Error).message))
  }
  for (const [k, v] of files) if (k.startsWith('sheets/') && dec(v).includes('\n#raw ')) raw++
  const issues = checkGladsheet(files)
  if (issues.length)
    return r(false, 'check', issues.map((i) => `${i.path}:${i.line ?? ''} ${i.message}`).join('\n'))
  let back: Uint8Array
  try {
    back = gladsheetToXlsx(files)
  } catch (e) {
    return r(false, 'decode', String((e as Error).message))
  }
  let before
  try {
    before = facts(bytes)
  } catch (e) {
    // the independent reading cannot read the original: only the fixed point is checked
    before = undefined
    void e
  }
  if (before) {
    const d = firstDiff(before, facts(back))
    if (d) return r(false, 'facts', d)
  }
  const again = xlsxToGladsheet(back)
  for (const k of new Set([...files.keys(), ...again.keys()])) {
    const a = files.get(k)
    const b = again.get(k)
    if (!a || !b || dec(a) !== dec(b)) return r(false, 'fixpoint', k)
  }
  return r(true, before ? 'ok' : 'ok-fixpoint')
}
