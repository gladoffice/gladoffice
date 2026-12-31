// SPDX-License-Identifier: Apache-2.0
// The robot singer in the renderer (docs/spec/music/singer.md).
import { describe, expect, it } from 'vitest'
import { renderScore } from '../src'
import { DATA_DIR, loadDataFromDisk } from '../src/synth/data-disk'
import { MusicRenderer } from '../src/synth/engine'
import { loadDataFor, setDataSource } from '../src/synth/load-data'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { song } from './sing-song'

describe('a sung score', () => {
  // first: the others load every file
  it('a sung score without its dictionary loaded says which file is missing', async () => {
    const doc = song('C D', 'hel-lo')
    expect(() => renderScore(doc)).toThrow('"sing-en.txt" is not loaded')
    const asked: string[] = []
    setDataSource(async (file) => {
      asked.push(file)
      return readFileSync(join(DATA_DIR, file))
    })
    await loadDataFor(doc)
    expect(asked).toEqual(['sing-en.txt'])
    expect(renderScore(doc).left.some((v) => Math.abs(v) > 0.05)).toBe(true)
  })

  it('a new word renders only its phrase again', () => {
    loadDataFromDisk()
    const renderer = new MusicRenderer()
    const doc = song('C D z E | F G z A', 'one me go so we be')
    expect(renderer.update(doc).stats).toMatchObject({ rendered: 3 })
    const edited = structuredClone(doc)
    edited.sections[0]!.bars[1]!.notes[doc.tracks[0]!.id]![0]!.lyric![0]!.text = 'day'
    const { stats, left } = renderer.update(edited)
    expect(stats).toMatchObject({ rendered: 1, reused: 2 })
    const whole = renderScore(edited).left
    const off = left.reduce((most, v, i) => Math.max(most, Math.abs(v - whole[i]!)), 0)
    expect(off).toBeLessThan(1e-4)
  })

  it('a section that cuts tails keeps a phrase whose consonants sound before it', () => {
    const doc = song('C D E F', 'one me go so')
    doc.sections.push({ ...structuredClone(doc.sections[0]!), id: 'b', cutTails: true })
    doc.sections[1]!.bars[0]!.notes[doc.tracks[0]!.id]![0]!.lyric![0]!.text = 'sun'
    doc.form = ['a', 'b']
    const { left, sampleRate } = renderScore(doc)
    const from = Math.round(2.2 * sampleRate)
    expect(left.subarray(from, from + sampleRate).some((v) => Math.abs(v) > 0.05)).toBe(true)
  })

  it('a sung score renders the same in chunks as whole', () => {
    const doc = song('C D z E | F G z A', 'one me go so we be')
    const pass = new MusicRenderer().progressive(doc)
    const whole = new MusicRenderer().update(doc).left
    for (let chunk = pass.next(30_000); chunk; chunk = pass.next(30_000)) {
      const { from, left } = chunk
      expect(left.every((v, i) => v === whole[from + i])).toBe(true)
    }
  })
})
