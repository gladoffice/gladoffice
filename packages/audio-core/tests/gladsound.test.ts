// SPDX-License-Identifier: Apache-2.0
// A `.gladsound` as a clip's sound (docs/spec/sound-effects.md, .gladsound documents).
import { describe, expect, it } from 'vitest'
import { writeSoundFile } from '@gladoffice/music-core/sound-file'
import { AudioDoc, mix } from '../src/index'
import { decodeGladsound, soundFileOf, wholeGladsound } from '../src/gladsound'
import { describeAudio } from '../src/inspect'
import { applyAudioOps } from '../src/ops'
import { decodeProject, readProject, writeProject } from '../src/project'
import { hasScore, isGladsound, isScore } from '../src/score-bytes'
import { jsonOf } from './project-helpers'

const RATE = 44100
const INFO = { bits: 16 as const }
const BLIP = {
  meta: { title: 'Blip' },
  layers: [{ recipe: 'tone', params: { freq: 700, decay: 0.03 } }],
}
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

async function made(op: object = {}, channels = 2) {
  const doc = new AudioDoc(RATE, channels, [])
  const result = await applyAudioOps(doc, [{ op: 'insertSound', document: BLIP, at: 0, ...op }])
  return { doc, result, clip: doc.tracks[0]?.clips[0] }
}

describe('a gladsound in the audio document', () => {
  it('insertSound takes a document and replaceSound changes it', async () => {
    const { doc, result, clip } = await made()
    expect(result).toMatchObject({ summary: [expect.stringContaining('Blip (.gladsound)')] })
    expect(doc.tracks[0]!.name).toBe('Blip')
    expect(isGladsound(clip!.source)).toBe(true)
    expect(isScore(clip!.source)).toBe(false)
    const read = describeAudio(doc).tracks[0]!.clips[0]!.gladsound as typeof BLIP
    expect(read).toMatchObject({ format: 'gladsound', schema: 1, ...BLIP })

    const before = mix(doc)
    const longer = { ...read, glow: 1, layers: [...read.layers, { recipe: 'tick', at: 0.5 }] }
    const change = await applyAudioOps(doc, [{ op: 'replaceSound', at: 0, document: longer }])
    expect(change).toMatchObject({ summary: [expect.stringContaining('kept but not used: glow')] })
    expect(soundFileOf(doc.tracks[0]!.clips[0]!.source)).toEqual(longer)
    expect(doc.length).toBeGreaterThan(0.5 * RATE)
    doc.undo()
    expect(mix(doc)).toEqual(before)
    expect(soundFileOf(doc.tracks[0]!.clips[0]!.source)).toEqual(read)
  })

  it('a bad document, both fields or neither refuse the op', async () => {
    const error = async (op: object) => {
      const result = await applyAudioOps(new AudioDoc(RATE, 2, []), [{ op: 'insertSound', ...op }])
      return 'failure' in result ? result.failure.error : ''
    }
    expect(await error({ document: { layers: [{ recipe: 'tone', at: -1 }] } })).toContain(
      'document.layers[0].at: ',
    )
    expect(await error({ document: BLIP, sound: 'click' })).toContain('not both')
    expect(await error({})).toContain('sound: required')
  })

  it('a trimmed gladsound is still more than its samples', async () => {
    const { doc } = await made()
    doc.trim('t1', 0, 1000)
    expect(wholeGladsound(doc)).toBeUndefined()
    expect(hasScore(doc.tracks)).toBe(true)
    expect(hasScore((await made({ gainDb: -6 })).doc.tracks)).toBe(false)
  })

  it('a changed sound says its layers are not kept', async () => {
    const { result, clip } = await made({ gainDb: -6 })
    expect(isGladsound(clip!.source)).toBe(false)
    expect(result).toMatchObject({ summary: [expect.stringContaining('layers cannot be edited')] })
  })

  it('a project keeps a gladsound as itself and plays it again', async () => {
    const { doc } = await made()
    const entries = await writeProject(doc, INFO)
    const file = [...entries.keys()].find((name) => name.endsWith('.gladsound'))!
    expect(text(entries.get(file)!)).toContain('"title": "Blip"')
    expect(jsonOf(entries)).toContain('"minor": 4')
    const { doc: again, warnings } = await decodeProject(await readProject(entries))
    expect(warnings).toEqual([])
    expect(mix(again)).toEqual(mix(doc))
    expect(isGladsound(again.tracks[0]!.clips[0]!.source)).toBe(true)
    expect(await writeProject(again, INFO)).toEqual(entries)
  })

  it('only a document that is one whole gladsound is written as one', async () => {
    const { doc, clip } = await made()
    const { bytes, dropped } = wholeGladsound(doc)!
    expect(dropped).toEqual([])
    expect(decodeGladsound(bytes).channels[0]!.length).toBe(Math.round(0.155 * 48000))
    doc.setMeta({ title: 'Bloop', album: 'A' })
    expect(text(wholeGladsound(doc)!.bytes)).toContain('"title": "Bloop"')
    expect(wholeGladsound(doc)!.dropped).toEqual(['album'])

    const changes: ((d: AudioDoc) => void)[] = [
      (d) => d.setTrack('t1', { volume: 0.5 }),
      (d) => d.trim('t1', 0, 1000),
      (d) => d.addTrack('More'),
      (d) => d.insert('t1', 0, [new Float32Array(10)]),
      (d) => d.setLabels([{ id: 'l1', from: 0, to: 0, text: 'x' }]),
    ]
    for (const change of changes) {
      change(doc)
      expect(wholeGladsound(doc), String(change)).toBeUndefined()
      doc.undo()
      expect(wholeGladsound(doc)).toBeDefined()
    }
    expect(clip!.at).toBe(0)
  })

  it("the document's Info goes into the file only once it changed", async () => {
    const { doc } = await made()
    const read = (opened?: object) => JSON.parse(text(wholeGladsound(doc, opened)!.bytes)).meta
    doc.setMeta({ title: 'Old' })
    expect(read({ title: 'Old' })).toEqual({ title: 'Blip' })
    expect(read()).toEqual({ title: 'Old' })
    doc.setMeta({})
    expect(read({ title: 'Old' })).toBeUndefined()
  })

  it('a file of layers this version does not know keeps them through a change of Info', async () => {
    const bytes = writeSoundFile({
      format: 'gladsound',
      schema: 1,
      meta: { title: 'T', mood: 'x' },
      layers: [{ recipe: 'later' }],
    })
    const { doc } = await made({ document: JSON.parse(text(bytes)) })
    doc.setMeta({ title: 'U' })
    expect(JSON.parse(text(wholeGladsound(doc)!.bytes))).toMatchObject({
      meta: { title: 'U', mood: 'x' },
      layers: [{ recipe: 'later' }],
    })
  })
})
