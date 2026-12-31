// SPDX-License-Identifier: Apache-2.0
// Sound and picture in clips (docs/spec/editors/design-slide-tools.md, Record a talk).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FakeRecorder, fakeRecorder, fakeStream } from './fake-recorder'
import { Takes } from './takes'

let now = 0
beforeEach(() => {
  now = 0
  fakeRecorder()
})
afterEach(() => vi.unstubAllGlobals())
const at = (ms: number) => (now = ms)
const start = (ended = () => {}) => {
  const device = fakeStream('audio')
  return {
    ...device,
    takes: new Takes(device.stream, { types: ['audio/webm;codecs=opus'] }, () => now, ended),
  }
}

it('each slide is a clip, cut where the next begins', async () => {
  const { takes, released } = start()
  takes.next()
  at(3000)
  takes.next()
  // a slide passed over goes on in the clip that has just begun
  at(3100)
  takes.next()
  at(5000)
  takes.tick()
  takes.stop()
  expect(await takes.clips(4900)).toEqual([
    { src: 'data:audio/webm;base64,AA==', at: 0, duration: 3000 },
    { src: 'data:audio/webm;base64,AQ==', at: 3000, duration: 1900 },
  ])
  expect(released).toHaveBeenCalledOnce()
})

it('the clip before runs until the next one does', () => {
  const { takes } = start()
  takes.next()
  const [first] = FakeRecorder.made
  const begin = vi.spyOn(FakeRecorder.prototype, 'start').mockImplementation(function (
    this: FakeRecorder,
  ) {
    this.state = 'recording'
  })
  at(1000)
  takes.next()
  expect(first!.state).toBe('recording')
  FakeRecorder.made[1]!.onstart()
  expect(first!.state).toBe('inactive')
  begin.mockRestore()
})

it('a clip of ten minutes is followed by the next', async () => {
  const { takes } = start()
  takes.next()
  at(599_000)
  takes.tick()
  at(600_000)
  takes.tick()
  at(700_000)
  takes.stop()
  expect((await takes.clips(700_000)).map((c) => c.duration)).toEqual([600_000, 100_000])
})

it('a slide right after such a cut has its own clip', async () => {
  const { takes } = start()
  takes.next()
  at(600_000)
  takes.tick()
  at(600_100)
  takes.next()
  at(610_000)
  takes.stop()
  expect((await takes.clips(610_000)).map((c) => c.at)).toEqual([0, 600_000, 600_100])
})

it('a cut the browser refuses ends the recording and keeps what there is', async () => {
  const ended = vi.fn()
  const { takes, released } = start(ended)
  takes.next()
  at(600_000)
  FakeRecorder.refuses = true
  takes.tick()
  takes.tick()
  expect(ended).toHaveBeenCalledOnce()
  expect(await takes.clips(700_000)).toMatchObject([{ at: 0, duration: 600_000 }])
  expect(released).toHaveBeenCalledOnce()
})

it('a device that goes away keeps its clips', async () => {
  const ended = vi.fn()
  const { takes, released } = start(ended)
  takes.next()
  at(2000)
  FakeRecorder.made[0]!.stop()
  expect(ended).toHaveBeenCalledOnce()
  at(4000)
  takes.next()
  expect(await takes.clips(9000)).toMatchObject([{ at: 0, duration: 2000 }])
  expect(released).toHaveBeenCalled()
})
