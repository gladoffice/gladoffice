// SPDX-License-Identifier: Apache-2.0
// docs/spec/gladdoc.md, Acceptance: the repo's sample documents through the codec and back.
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { docxToGladdoc, gladdocToDocx, packGladdoc } from '../src/index'
import { compareDocx } from './compare'
import { engineModel } from './engine-model'
import { firstDiff } from './corpus'

const repo = new URL('../../../', import.meta.url)
const dirDocs = (d: string) =>
  readdirSync(new URL(d, repo))
    .filter((f) => f.endsWith('.docx'))
    .map((f) => d + f)
/** every repo sample docx: the Docs fixtures, the generated ones and a Word-written file */
export const SAMPLES = [
  ...dirDocs('fixtures/docs/'),
  ...dirDocs('fixtures/generated/'),
  'apps/docs/tests/encrypted-fixtures/office-agile-plain.docx',
]
const read = (f: string) => new Uint8Array(readFileSync(new URL(f, repo)))

describe('round trip', () => {
  it('every repo sample docx round-trips with equal normalised parts', () => {
    expect(SAMPLES.length).toBeGreaterThan(35)
    const failures: string[] = []
    for (const f of SAMPLES) {
      const bytes = read(f)
      const cmp = compareDocx(bytes, gladdocToDocx(docxToGladdoc(bytes)))
      if (cmp.diffs.length)
        failures.push(
          `${f}: ${cmp.diffs.map((d) => `${d.kind} ${d.part} ${d.detail ?? ''}`).join('; ')}`,
        )
    }
    expect(failures).toEqual([])
  })

  it('the Docs engine parses the round-tripped docx to the same model', async () => {
    const failures: string[] = []
    for (const f of SAMPLES) {
      const bytes = read(f)
      const d = firstDiff(
        await engineModel(bytes),
        await engineModel(gladdocToDocx(docxToGladdoc(bytes))),
      )
      if (d) failures.push(`${f}: ${d}`)
    }
    expect(failures).toEqual([])
  })

  it('encoding is deterministic: the same docx gives the same bytes', () => {
    for (const f of [
      'fixtures/docs/27-long-document.docx',
      'fixtures/docs/13-comments.docx',
      'fixtures/docs/06-images-inline.docx',
    ]) {
      const bytes = read(f)
      const a = packGladdoc(docxToGladdoc(bytes))
      const b = packGladdoc(docxToGladdoc(bytes))
      expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true)
      // and decoding twice gives the same docx
      const files = docxToGladdoc(bytes)
      expect(Buffer.from(gladdocToDocx(files)).equals(Buffer.from(gladdocToDocx(files)))).toBe(true)
    }
  })

  it('a decoded .gladdoc encodes to the same entries (a stable fixed point)', () => {
    for (const f of [
      'fixtures/docs/27-long-document.docx',
      'fixtures/docs/02-lists.docx',
      'fixtures/docs/13-comments.docx',
    ]) {
      const first = docxToGladdoc(read(f))
      const second = docxToGladdoc(gladdocToDocx(first), { previous: first })
      const text = (m: Map<string, Uint8Array>) =>
        [...m].map(([k, v]) => k + '\n' + Buffer.from(v).toString('base64')).sort()
      expect(text(second)).toEqual(text(first))
    }
  })
})
