// SPDX-License-Identifier: MIT
// Beats for video template authors (docs/spec/video.md, 3, Beat grid).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { beatsToMs, templateBeatGrid } from '../tools/lib/beats.mjs'

const catalog = join(import.meta.dirname, '..', '..', 'music-library', 'library', 'catalog.json')

describe('template beats', () => {
  it("a template's library music gives its beat grid", () => {
    const piece = (
      JSON.parse(readFileSync(catalog, 'utf8')) as { pieces: { id: string; bpm: number }[] }
    ).pieces.find((p) => p.bpm >= 20 && p.bpm <= 300)!
    const audio = [
      {
        id: 'm',
        track: 'music' as const,
        src: '',
        piece: piece.id,
        name: 'm',
        start: 400,
        duration: 9000,
      },
    ]
    const grid = templateBeatGrid({ audio }, catalog)!
    expect(grid.bpm).toBe(piece.bpm)
    expect(beatsToMs(grid, 4)).toBeCloseTo(400 + (4 * 60_000) / piece.bpm, 6)
    expect(templateBeatGrid({ audio: [] }, catalog)).toBeNull()
  })
})
