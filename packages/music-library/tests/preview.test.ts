// SPDX-License-Identifier: Apache-2.0
// The preview's renders (docs/spec/music-library.md, Library view › Preview).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseMusicFile } from '@gladoffice/music-core'
import { dataFilesFor, registerData } from '@gladoffice/music-core/data'
import type { LibraryCatalog } from '../src/catalog'
import { HEAD_SECONDS, headOf, renderParts, type RenderPart } from '../src/preview-render'

const root = join(import.meta.dirname, '..', 'library')
const catalog = JSON.parse(readFileSync(join(root, 'catalog.json'), 'utf8')) as LibraryCatalog
const models = join(import.meta.dirname, '..', '..', 'music-core', 'models')
/** the data files a piece's presets need, as the preview Worker loads them */
const withData = <T extends Parameters<typeof dataFilesFor>[0]>(doc: T): T => {
  for (const file of dataFilesFor(doc)) registerData(file, readFileSync(join(models, file)))
  return doc
}

describe('preview', () => {
  it("the preview's head render equals the start of the full render", () => {
    // a piece of several sections
    const piece = catalog.pieces.find((p) => !p.collection && p.seconds > 40 && p.seconds < 70)!
    const doc = withData(
      parseMusicFile(readFileSync(join(root, 'pieces', `${piece.id}.gladmusic`))),
    )
    const head = headOf(doc)!
    expect(head.seconds).toBeGreaterThanOrEqual(HEAD_SECONDS)
    expect(head.doc.form.length).toBeLessThan(doc.form.length)
    const parts: RenderPart[] = []
    renderParts(doc, (part) => parts.push(part))
    expect(parts.map((p) => p.part)).toEqual(['head', 'full'])
    const [first, whole] = parts as [RenderPart, RenderPart]
    expect(first.valid).toBe(head.seconds)
    const n = Math.floor(first.valid * first.sampleRate)
    let worst = 0
    for (let i = 0; i < n; i++)
      worst = Math.max(
        worst,
        Math.abs(first.left[i]! - whole.left[i]!),
        Math.abs(first.right[i]! - whole.right[i]!),
      )
    expect(worst).toBeLessThan(1e-6)
    expect(whole.left.length / whole.sampleRate).toBeGreaterThan(piece.seconds)
  })

  it('a piece shorter than the head renders once', () => {
    const doc = withData(
      parseMusicFile(readFileSync(join(root, 'pieces', `${catalog.pieces[0]!.id}.gladmusic`))),
    )
    const short = { ...doc, form: doc.form.slice(0, 1) }
    expect(headOf(short)).toBeNull()
  })
})
