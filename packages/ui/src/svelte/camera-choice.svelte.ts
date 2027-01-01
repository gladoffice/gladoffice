// SPDX-License-Identifier: Apache-2.0
// The camera of a recorded talk (docs/spec/editors/design-slide-tools.md, Record a talk, Camera
// picture) and of the QR code tool (docs/spec/tools.md): off until the person turns it on, which
// alone asks for it.
import {
  canOpenMicrophone,
  deniedMicrophone as denied,
  releaseMicrophone as release,
} from '@gladoffice/platform/microphone'

export class CameraChoice {
  readonly #video: MediaTrackConstraints
  /** `video`: the picture wanted, as `getUserMedia` takes it */
  constructor(video: MediaTrackConstraints) {
    this.#video = video
  }

  /** the camera's picture while it is on */
  stream = $state.raw<MediaStream | null>(null)
  /** the cameras there are, known once one is on, and the one that is */
  devices = $state.raw<MediaDeviceInfo[]>([])
  device = $state('')
  /** the browser asks the person now */
  asking = $state(false)
  error = $state<'denied' | 'missing' | null>(null)
  #turn = 0

  /** Turn the camera on (`device`: that one) or off; what an earlier call still opens is let go. */
  async turn(on: boolean, device?: string): Promise<void> {
    const turn = ++this.#turn
    if (this.stream) release(this.stream)
    this.stream = null
    this.error = null
    this.asking = on
    if (!on) return
    try {
      if (!canOpenMicrophone()) throw new Error('no camera')
      const id = device ? { deviceId: { exact: device } } : {}
      const { mediaDevices } = navigator
      const stream = await mediaDevices.getUserMedia({ video: { ...this.#video, ...id } })
      if (turn !== this.#turn) return release(stream)
      this.stream = stream
      const [track] = stream.getVideoTracks()
      track!.addEventListener('ended', () => {
        if (this.stream === stream) void this.turn(false)
      })
      this.device = track!.getSettings().deviceId ?? ''
      const all = await mediaDevices.enumerateDevices()
      this.devices = all.filter((d) => d.kind === 'videoinput')
    } catch (error) {
      if (turn === this.#turn) this.error = denied(error) ? 'denied' : 'missing'
    } finally {
      if (turn === this.#turn) this.asking = false
    }
  }

  /** the running camera, handed to the recording, which turns it off */
  take(): MediaStream | null {
    const { stream } = this
    this.stream = null
    return stream
  }
}
