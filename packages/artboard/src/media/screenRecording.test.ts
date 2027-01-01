// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { canRecordScreen, recordScreen, startScreenRecording } from './screenRecording'

class FakeRecorder {
  static isTypeSupported = (t: string) => t === 'video/webm'
  state = 'inactive'
  mimeType: string
  ondataavailable: ((e: { data: Blob }) => void) | null = null
  onstart: (() => void) | null = null
  onstop: (() => void) | null = null
  constructor(_stream: unknown, opts?: { mimeType: string }) {
    this.mimeType = opts?.mimeType ?? ''
  }
  start() {
    this.state = 'recording'
    this.onstart?.()
  }
  stop() {
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['frames'], { type: 'video/webm' }) })
    this.onstop?.()
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('screen recording', () => {
  it('records what is shared until it stops, as a webm file', async () => {
    const stopped = vi.fn()
    const track = { stop: stopped, addEventListener: vi.fn() }
    const stream = { getTracks: () => [track], getVideoTracks: () => [track] }
    vi.stubGlobal('MediaRecorder', FakeRecorder)
    vi.stubGlobal('navigator', { mediaDevices: { getDisplayMedia: vi.fn(async () => stream) } })
    expect(canRecordScreen()).toBe(true)
    const recording = await startScreenRecording()
    recording.stop()
    const file = (await recording.done)!
    expect(file.type).toBe('video/webm')
    expect(file.name).toBe('Screen Recording.webm')
    expect(stopped).toHaveBeenCalled()
  })

  it('a recording ends by itself at its limit', async () => {
    const track = { stop: vi.fn(), addEventListener: vi.fn() }
    const stream = { getTracks: () => [track], getVideoTracks: () => [track] }
    let recorder!: FakeRecorder
    vi.stubGlobal(
      'MediaRecorder',
      new Proxy(FakeRecorder, {
        construct: (Recorder, args: ConstructorParameters<typeof FakeRecorder>) =>
          (recorder = new Recorder(...args)),
      }),
    )
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000)
    const { done } = recordScreen(stream as unknown as MediaStream, { limit: 5000 })
    const piece = { data: new Blob(['frames']) }
    now.mockReturnValue(5999)
    recorder.ondataavailable!(piece)
    expect(recorder.state).toBe('recording')
    now.mockReturnValue(6000)
    recorder.ondataavailable!(piece)
    expect(recorder.state).toBe('inactive')
    expect(await done).not.toBeNull()

    recordScreen(stream as unknown as MediaStream, { full: (bytes) => bytes >= 12 })
    recorder.ondataavailable!(piece)
    expect(recorder.state).toBe('recording')
    recorder.ondataavailable!(piece)
    expect(recorder.state).toBe('inactive')
    now.mockRestore()
  })

  it('a recorder that cannot start stops the shared screen', async () => {
    const stopped = vi.fn()
    const track = { stop: stopped, addEventListener: vi.fn() }
    const stream = { getTracks: () => [track], getVideoTracks: () => [track] }
    vi.stubGlobal(
      'MediaRecorder',
      class extends FakeRecorder {
        override start(): void {
          throw new Error('NotSupportedError')
        }
      },
    )
    vi.stubGlobal('navigator', { mediaDevices: { getDisplayMedia: vi.fn(async () => stream) } })
    await expect(startScreenRecording()).rejects.toThrow('NotSupportedError')
    expect(stopped).toHaveBeenCalled()
  })
})
