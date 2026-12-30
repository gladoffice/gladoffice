// SPDX-License-Identifier: Apache-2.0
// The controller's edits that end in a Worker or a linked tab, by the document they leave.
import { expect, it, vi } from 'vitest'
import { AudioDoc, keepSourceMedia, type Channels } from '@gladoffice/audio-core'
import type { EditorContext } from '@gladoffice/platform'
import { AudioController } from '../src/controller.svelte'
import { EFFECTS } from '../src/effects'
import { openLinkedScore } from '../src/score'
import { RATE, setup } from './harness'

setup()

const S = (seconds: number) => seconds * RATE
const controllerOf = (doc: AudioDoc) =>
  new AudioController(
    doc,
    () => {},
    () => {},
    async () => null,
  )

it('Remove silence moves the points of a curve with the sound, in one undo step', async () => {
  const sound = new Float32Array(S(5)).fill(0.5)
  sound.fill(0, S(1), S(2))
  const doc = AudioDoc.fromChannels([sound], RATE, 'A')
  const volume = [
    { at: 0, value: 0 },
    { at: S(2), value: -60 },
    { at: S(3), value: -60 },
    { at: S(4), value: 0 },
  ]
  doc.setTrack('t1', { curves: { volume } })
  const controller = controllerOf(doc)
  const effect = EFFECTS.find((e) => e.id === 'removeSilence')!
  expect(await controller.applyEffect(effect, [-50, 0.5])).toBe(true)
  expect(doc.length).toBe(S(4))
  expect(doc.tracks[0]!.curves!.volume!.slice(-3)).toEqual([
    { at: S(1), value: -60 },
    { at: S(2), value: -60 },
    { at: S(3), value: 0 },
  ])
  expect(controller.selection).toEqual({ track: 't1', start: 0, end: S(4) })
  doc.undo()
  expect(doc.length).toBe(S(5))
  expect(doc.tracks[0]!.curves!.volume).toEqual(volume)
})

it('the linked tab of a song saves into that song, not into an older copy pasted before it', async () => {
  const version = (n: number): Channels =>
    keepSourceMedia([new Float32Array(S(1)).fill(n / 10)], {
      bytes: Uint8Array.of(n),
      rate: RATE,
      channels: 1,
      frames: S(1),
      name: 'cue.gladmusic',
    })
  const [a, b, c] = [version(1), version(2), version(3)]
  const doc = new AudioDoc(RATE, 1)
  doc.addTrack('Voice', [{ source: [new Float32Array(S(1))], offset: 0, length: S(1), at: 0 }])
  doc.addTrack('Cue', [{ source: a, offset: 0, length: S(1), at: 0 }])
  const controller = controllerOf(doc)
  controller.select({ track: 't2', start: 0, end: S(1) })
  controller.copy()
  const openLinked = vi.fn<NonNullable<EditorContext['openLinked']>>()
  openLinkedScore(openLinked, controller, a)
  const [file, host] = openLinked.mock.calls[0]!
  const load = vi.spyOn(controller, 'load')
  load.mockResolvedValueOnce(b)
  expect(await host.save(file)).toBe('saved')
  controller.select({ track: 't1', start: S(1), end: S(1) })
  controller.paste()
  load.mockResolvedValueOnce(c)
  expect(await host.save(file)).toBe('saved')
  const heard = (id: string) => doc.track(id).clips.at(-1)!.source[0]
  expect(heard('t1')).toBe(a[0])
  expect(heard('t2')).toBe(c[0])
})
