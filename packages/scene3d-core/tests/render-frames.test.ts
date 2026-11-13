// SPDX-License-Identifier: Apache-2.0
// Frames for a video (docs/spec/scene3d.md, Phase 2: video export): the schedule and the
// loop that seeks, draws and captures, with a fake renderer in place of WebGL.
import { describe, expect, it } from 'vitest'
import {
  RenderError,
  frameSchedule,
  playFrames,
  type FramePlayer,
  type FrameRenderer,
} from '../src/render'

/** a player that records every seek and poses "the scene" at that time */
function fakePlayer(duration: number) {
  const seeks: number[] = []
  let pose = -1
  const player: FramePlayer = {
    get duration() {
      return duration
    },
    get time() {
      return pose
    },
    seek(time) {
      seeks.push(time)
      pose = time
    },
  }
  return { player, seeks, pose: () => pose }
}

/** a renderer that captures the pose it sees, its timestamp and duration */
function fakeRenderer(pose: () => number) {
  const frames: { pose: number; timestamp: number; duration: number }[] = []
  let disposed = 0
  const renderer: FrameRenderer<{ pose: number }> = {
    frame(timestamp, duration) {
      frames.push({ pose: pose(), timestamp, duration })
      return { pose: pose() }
    },
    dispose: () => disposed++,
  }
  return { renderer, frames, disposed: () => disposed }
}

const collect = async <T>(frames: AsyncIterable<T>) => {
  const out: T[] = []
  for await (const f of frames) out.push(f)
  return out
}

describe('frames', () => {
  it('frames are rendered at exact clip times', async () => {
    // the whole clip: 2 s at 30 fps is 60 frames, frame n at n / 30 exactly
    const whole = frameSchedule(2, 30)
    expect(whole.count).toBe(60)
    expect(whole.times[0]).toBe(0)
    expect(whole.times[1]).toBe(1 / 30)
    expect(whole.times[59]).toBe(59 / 30)
    expect(whole.times.every((t, n) => t === n / 30)).toBe(true)
    // timestamps in microseconds from the first frame; the durations add up to the length
    expect(whole.timestamps[1]).toBe(33_333)
    expect(whole.durations.reduce((a, b) => a + b, 0)).toBe(2_000_000)

    // a range: from 0.5 s to 1.5 s at 24 fps, frames 12 to 35 of the clip
    const part = frameSchedule(5, 24, { start: 0.5, end: 1.5 })
    expect(part.count).toBe(24)
    expect(part.times[0]).toBe(12 / 24)
    expect(part.times[23]).toBe(35 / 24)
    expect(part.timestamps[0]).toBe(0)

    // the loop seeks to each time, draws there, and reports progress
    const { player, seeks, pose } = fakePlayer(2)
    const fake = fakeRenderer(pose)
    const progress: [number, number][] = []
    const frames = await collect(
      playFrames(fake.renderer, player, frameSchedule(1, 25), {
        onProgress: (done, total) => progress.push([done, total]),
      }),
    )
    expect(frames).toHaveLength(25)
    expect(seeks.slice(0, 25)).toEqual(Array.from({ length: 25 }, (_, n) => n / 25))
    // each frame is drawn at the pose of its own time
    expect(fake.frames.map((f) => f.pose)).toEqual(seeks.slice(0, 25))
    expect(frames[3]).toMatchObject({
      index: 3,
      time: 3 / 25,
      timestamp: 120_000,
      duration: 40_000,
    })
    expect(frames[3]!.frame).toEqual({ pose: 3 / 25 })
    expect(progress.at(-1)).toEqual([25, 25])
    // the renderer is closed and the player put back where it was
    expect(fake.disposed()).toBe(1)
    expect(seeks.at(-1)).toBe(-1)
  })

  it('a cancelled export stops between frames and closes the renderer', async () => {
    const { player, pose } = fakePlayer(2)
    const fake = fakeRenderer(pose)
    const abort = new AbortController()
    const frames: number[] = []
    await expect(async () => {
      for await (const f of playFrames(fake.renderer, player, frameSchedule(2, 30), {
        signal: abort.signal,
      })) {
        frames.push(f.index)
        if (f.index === 4) abort.abort()
      }
    }).rejects.toMatchObject({ name: 'AbortError' })
    expect(frames).toEqual([0, 1, 2, 3, 4])
    expect(fake.frames).toHaveLength(5)
    expect(fake.disposed()).toBe(1)
    // an export cancelled before it starts draws nothing
    const early = fakeRenderer(pose)
    await expect(
      collect(playFrames(early.renderer, player, frameSchedule(1, 30), { signal: abort.signal })),
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(early.frames).toHaveLength(0)
    expect(early.disposed()).toBe(1)
  })

  it('a bad frame rate or range is refused', () => {
    const code = (run: () => unknown) => {
      try {
        run()
      } catch (error) {
        expect(error).toBeInstanceOf(RenderError)
        return (error as RenderError).code
      }
      return 'no error'
    }
    expect(code(() => frameSchedule(2, 0))).toBe('range')
    expect(code(() => frameSchedule(2, 500))).toBe('range')
    expect(code(() => frameSchedule(2, 30, { start: 1.5, end: 1 }))).toBe('range')
    expect(code(() => frameSchedule(0, 30))).toBe('range')
    // a range past the clip is cut to it
    expect(frameSchedule(2, 30, { start: 1, end: 9 }).count).toBe(30)
    // a range shorter than a frame is one frame
    expect(frameSchedule(2, 30, { start: 1, end: 1.01 }).count).toBe(1)
  })
})
