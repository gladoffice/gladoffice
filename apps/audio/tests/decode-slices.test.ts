// SPDX-License-Identifier: Apache-2.0
// Opening a long WAV leaves the page free and stops on Cancel (docs/spec/audio.md, Long
// actions › Opening): counted in other tasks, not in time.
import { writeWav } from '@gladoffice/audio-core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { decodeAudio } from '../src/decode'

const wav = writeWav([new Float32Array(48000 * 60).fill(0.5)], 48000)
const browserDecoder = vi.fn()

beforeEach(() => {
  // every look at the clock is a slice later, so each step ends its slice on any machine
  let now = 0
  vi.spyOn(performance, 'now').mockImplementation(() => (now += 1000))
  vi.stubGlobal('OfflineAudioContext', browserDecoder)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('a long WAV opens a step at a time: other tasks run meanwhile', async () => {
  let tasks = 0
  let running = true
  const other = () => {
    tasks++
    if (running) setImmediate(other)
  }
  setImmediate(other)
  const { channels } = await decodeAudio(wav)
  running = false
  expect(channels[0]!.length).toBe(48000 * 60)
  expect(tasks).toBeGreaterThan(100)
})

it("a cancelled WAV stops, and is not given to the browser's decoder", async () => {
  const cancel = new AbortController()
  const opening = decodeAudio(wav, { signal: cancel.signal })
  setImmediate(() => cancel.abort())
  await expect(opening).rejects.toMatchObject({ name: 'AbortError' })
  expect(browserDecoder).not.toHaveBeenCalled()
})
