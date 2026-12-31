// SPDX-License-Identifier: Apache-2.0
// A device and a MediaRecorder for tests: what is recorded is the clip's number, and nothing opens.
import { vi } from 'vitest'

export class FakeRecorder {
  static made: FakeRecorder[] = []
  static refuses = false
  static isTypeSupported = () => true
  state: 'inactive' | 'recording' = 'inactive'
  ondataavailable: (e: { data: Blob }) => void = () => {}
  onstart = () => {}
  onstop = () => {}
  readonly mimeType: string
  constructor(
    readonly stream: MediaStream,
    options: MediaRecorderOptions,
  ) {
    this.mimeType = options.mimeType!
    FakeRecorder.made.push(this)
  }
  start() {
    if (FakeRecorder.refuses) throw new DOMException('no', 'NotSupportedError')
    this.state = 'recording'
    this.onstart()
  }
  /** also what a device that goes away does */
  stop() {
    this.state = 'inactive'
    this.ondataavailable({ data: new Blob([new Uint8Array([FakeRecorder.made.indexOf(this)])]) })
    this.onstop()
  }
}

export function fakeRecorder() {
  FakeRecorder.made = []
  FakeRecorder.refuses = false
  vi.stubGlobal('MediaRecorder', FakeRecorder)
}

export function fakeStream(kind: 'audio' | 'video') {
  const track = Object.assign(new EventTarget(), {
    kind,
    stop: vi.fn(),
    getSettings: () => ({ deviceId: 'one' }),
  })
  const tracks = () => [track]
  return {
    stream: { getTracks: tracks, getVideoTracks: tracks } as unknown as MediaStream,
    released: track.stop,
    track,
  }
}
