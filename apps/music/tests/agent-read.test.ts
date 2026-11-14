// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { applyMusicOps, musicOpCatalogBody, newScore } from '@gladoffice/music-core'
import { SAVE_THROUGH_WORKSPACE } from '@gladoffice/platform/agent-surface'
import { MUSIC_SYSTEM_PROMPT, scoreText, selectionLabel } from '../src/agent/surface'

describe('music agent read', () => {
  it('the editor prompt sends saving and exporting to the workspace tools', () => {
    expect(MUSIC_SYSTEM_PROMPT).toContain(SAVE_THROUGH_WORKSPACE)
    expect(MUSIC_SYSTEM_PROMPT).not.toContain('Never save, export')
  })
  it('music surface reads lyrics and blended chords', () => {
    const result = applyMusicOps(newScore(), [
      { op: 'set_note', section: 'a', bar: 1, note: 1, pitch: 'C4', dur: '2' },
      { op: 'set_note', section: 'a', bar: 1, note: 2, pitch: 'D4', dur: '2' },
      { op: 'set_lyrics', section: 'a', bar: 1, text: 'Hel-lo_' },
      { op: 'set_lyric', section: 'a', bar: 1, note: 1, verse: 2, text: 'Oh' },
      {
        op: 'set_note',
        section: 'a',
        bar: 2,
        note: 1,
        pitch: 'C4',
        chord: ['E4', 'G4'],
        blend: true,
      },
    ])
    if ('failure' in result) throw new Error(JSON.stringify(result.failure))
    const text = scoreText(result.doc)
    expect(text).toContain('C4/2 lyric="Hel"- lyric2="Oh"')
    expect(text).toContain('D4/2 lyric="lo"_')
    expect(text).toContain('C4+E4+G4/1 blend')
  })
})

// docs/spec/music.md, Agent surface: the real-model review of 2026-11-05
describe('music agent prompt and labels', () => {
  it('the score text names each section by id so the model uses the id', () => {
    const text = scoreText(newScore())
    expect(text).toMatch(/^Section id "a", name "[^"]+" \(\d+ bars\)$/m)
  })

  it("a track's line names its clef when one is set", () => {
    const doc = newScore()
    expect(scoreText(doc)).not.toContain('; clef ')
    doc.tracks.find((t) => t.id === 'melody')!.clef = 'alto'
    expect(scoreText(doc)).toMatch(/^- melody .*; clef alto$/m)
  })

  it('the prompt keeps batches short and the tempo global', () => {
    expect(MUSIC_SYSTEM_PROMPT).toContain('at most 4 bars per music_apply')
    expect(MUSIC_SYSTEM_PROMPT).toContain('set_global')
    expect(MUSIC_SYSTEM_PROMPT).toContain('never its name')
  })

  it('the prompt and the guide point one section\'s mix to set_section_mix', () => {
    expect(MUSIC_SYSTEM_PROMPT).toContain(
      'The mix (set_track_mix) applies to the whole song, in every section; for one section only (mute the drums in the intro, a louder pad in the chorus) use set_section_mix.',
    )
    const note = musicOpCatalogBody().ops.find((o) => o.op === 'set_track_mix')?.note
    expect(note).toContain('whole song')
    expect(note).toContain('set_section_mix')
    expect(musicOpCatalogBody().ops.find((o) => o.op === 'set_section_mix')?.note).toContain(
      'one section',
    )
  })

  it('a selection reads as track, section and bars, once', () => {
    const doc = newScore()
    const track = doc.tracks.find((t) => t.kind === 'notes')!
    const section = doc.sections[0]!
    const label = selectionLabel(doc, track.id, [
      { section: section.id, bar: 1, note: 1 },
      { section: section.id, bar: 1, note: 4 },
    ])
    expect(label).toBe(`${track.name}, ${section.name} (section "${section.id}"): bar 1, notes 1–4`)
    expect(
      selectionLabel(doc, track.id, [
        { section: section.id, bar: 1, note: 2 },
        { section: section.id, bar: 2, note: 1 },
        { section: section.id, bar: 3, note: 1 },
      ]),
    ).toBe(`${track.name}, ${section.name} (section "${section.id}"): bars 1–3, 3 notes`)
  })
})
