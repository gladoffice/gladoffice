// SPDX-License-Identifier: Apache-2.0
/**
 * The microphone, asked for only when the user presses Record (docs/spec/video.md, Voice;
 * docs/spec/music/hum.md, Record melody): whether the browser can record, opening and
 * releasing the input, and telling a refusal from a missing device.
 */

/** the browser can open a microphone */
export const canOpenMicrophone = (): boolean =>
  typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia

/** ask for the microphone; rejects when the user declines or there is none */
export const openMicrophone = (audio: MediaTrackConstraints | true = true): Promise<MediaStream> =>
  navigator.mediaDevices.getUserMedia({ audio })

/** whether an error from `openMicrophone` means the user (or the browser) said no */
export const deniedMicrophone = (error: unknown): boolean =>
  error instanceof DOMException &&
  (error.name === 'NotAllowedError' || error.name === 'SecurityError')

/** stop using the microphone (the browser's indicator goes off) */
export const releaseMicrophone = (stream: MediaStream): void => {
  for (const track of stream.getTracks()) track.stop()
}
