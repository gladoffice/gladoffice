// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  newScore,
  parseMusicFile,
  type InstrumentPreset,
  type MusicDoc,
} from '@gladoffice/music-core'
import { mismatchedWords, nameTracksByInstrument } from '../scripts/instrument-names'
import { generatedPieces, renameInFile } from '../scripts/track-names'

const PACKAGE = join(import.meta.dirname, '..')

const score = (tracks: [string, InstrumentPreset][]): MusicDoc => {
  const doc = newScore()
  const track = doc.tracks[0]!
  return {
    ...doc,
    tracks: tracks.map(([name, preset], i) => ({
      ...track,
      id: `t${i}`,
      name,
      instrument: { preset, params: {} },
    })),
  }
}

/** the authors of pieces that replaced a re-orchestrated piece (M1, Duet) */
const REPLACED_BY = new Set(['GPT 6.2 Astra max', 'Opus 5.5'])

describe('track names after re-orchestration', () => {
  it('a track is renamed when its name mentions an instrument its preset is not', () => {
    // the owner's examples: low strings on a finger bass, a felt kick on a cajón
    expect(mismatchedWords('Low strings', 'fingerBass')).toEqual(['strings'])
    expect(mismatchedWords('Felt kick', 'cajon')).toEqual(['kick'])
    // fitting names stay: strings are bowed, plucked or struck; a brushed strum is a guitar's
    for (const [name, preset] of [
      ['Low strings', 'doubleBass'],
      ['Silk-string answer', 'guzheng'],
      ['Warm chord brushes', 'nylonGuitar'],
      ['Felt electric piano', 'epiano'],
      ['Sitar-like drone', 'harp'],
      ['Bodhran pulse', 'cajon'],
      ['Tiny brass bells', 'glockenspiel'],
      ['Flute-register organ', 'organ'],
      ['Soft kick', 'kickDrum'],
    ] as [string, InstrumentPreset][])
      expect(mismatchedWords(name, preset), `${name} on ${preset}`).toEqual([])
    // a named part, a rhythm pattern, a clap and another track named as context keep the name
    for (const [name, preset] of [
      ['Kushaura — warm electric tines', 'piano'],
      ['Kutsinhira — low wood plucks', 'marimba'],
      ['Kendang pulse / kick', 'gong'],
      ['Middle bell / balungan', 'marimba'],
      ['Son clave', 'bongos'],
      ['Palm clap', 'snareDrum'],
      ['Handclap snare', 'snareDrum'],
      ['Dry handclap-like snare', 'congas'],
      ['Fiddle beside the whistle', 'fiddle'],
    ] as [string, InstrumentPreset][])
      expect(mismatchedWords(name, preset), `${name} on ${preset}`).toEqual([])
    expect(mismatchedWords('Low horn joining the duet', 'flute')).toEqual(['horn'])
    // a stand-in keeps the generator's name
    expect(mismatchedWords('Low strings', 'bass')).toEqual([])
    expect(mismatchedWords('Bell answers', 'marimba')).toEqual(['bell'])
    expect(mismatchedWords('Electric piano call', 'piano')).toEqual(['electric piano'])
    expect(mismatchedWords('Warm strings', 'choir')).toEqual(['strings'])

    const input = score([
      ['Low strings', 'fingerBass'],
      ['Felt kick', 'cajon'],
      ['Upper strings', 'choir'],
      ['Lower strings', 'choir'],
      ['Electric piano call', 'piano'],
      ['Piano', 'piano'],
      ['Shaker hat', 'shaker'],
      ['Classical guitar bass strings', 'doubleBass'],
      ['Warm pluck melody', 'pluck'],
    ])
    const { doc, renames } = nameTracksByInstrument(input)
    expect(doc.tracks.map((track) => track.name)).toEqual([
      'Bass 1',
      'Cajón',
      'Choir 1',
      'Choir 2',
      'Piano 2',
      'Piano',
      'Shaker',
      'Bass 2',
      'Warm pluck melody',
    ])
    expect(renames[0]).toEqual({
      track: 't0',
      from: 'Low strings',
      to: 'Bass 1',
      preset: 'fingerBass',
      words: ['strings'],
    })
    // only names change, and a second pass changes nothing
    const unnamed = (d: MusicDoc) => ({ ...d, tracks: d.tracks.map((t) => ({ ...t, name: '' })) })
    expect(unnamed(doc)).toEqual(unnamed(input))
    expect(nameTracksByInstrument(doc)).toEqual({ doc, renames: [] })
  })

  it('every re-orchestrated library track name fits its instrument, and only names changed (owner, 2026-11-02)', () => {
    const ids = generatedPieces()
    expect(ids.length).toBeGreaterThan(1000)
    for (const id of ids) {
      const doc = parseMusicFile(
        readFileSync(join(PACKAGE, 'library', 'pieces', `${id}.gladmusic`)),
      )
      for (const track of doc.tracks)
        expect(mismatchedWords(track.name, track.instrument.preset), `${id}/${track.id}`).toEqual(
          [],
        )
    }
    // the record lists every rename: putting the old names back and renaming again gives
    // the library's score, so nothing but the listed names changed
    const rows = readFileSync(join(PACKAGE, 'TRACK-NAMES.md'), 'utf8')
      .split('\n')
      .filter((line) => /^\| [a-z0-9-]+-\d+ +\|/.test(line))
      .map((line) => line.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|')))
    expect(rows).toHaveLength(1088)
    const byPiece = new Map<string, string[][]>()
    for (const row of rows) byPiece.set(row[1]!, [...(byPiece.get(row[1]!) ?? []), row])
    expect(byPiece.size).toBe(657)
    for (const [id, renamed] of byPiece) {
      const text = readFileSync(join(PACKAGE, 'library', 'pieces', `${id}.gladmusic`), 'utf8')
      // M1 (2026-11-19) and Duet (2026-11-25, corporate-01 by Opus 5.5) replaced these pieces with
      // new ones written at their final instruments: the record describes the pieces they replaced
      if (REPLACED_BY.has(parseMusicFile(text).meta.composer ?? '')) continue
      const old = renameInFile(
        text,
        renamed.map(([, , track, from, to, preset]) => ({
          track: track!,
          from: to!,
          to: from!,
          preset: preset as InstrumentPreset,
          words: [],
        })),
      )
      expect(nameTracksByInstrument(parseMusicFile(old)).doc, id).toEqual(parseMusicFile(text))
    }
  })
})
