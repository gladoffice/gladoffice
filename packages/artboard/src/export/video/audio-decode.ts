// SPDX-License-Identifier: Apache-2.0
import { dataUrlBytes } from '@gladoffice/platform/base64'
import { RATE } from './audio-mix'
import type { Decoded } from './audio-read'

/**
 * a file's sound decoded at `rate` by the browser (an OfflineAudioContext resamples);
 * `copy: false` hands out the AudioBuffer's own channels, for a caller that only reads them
 */
export async function decodeAudio(
  src: string,
  { copy = true, rate = RATE } = {},
): Promise<Decoded> {
  // data URLs are read here: the page's CSP lets fetch read blob URLs only
  const bytes = src.startsWith('data:')
    ? dataUrlBytes(src)
    : new Uint8Array(await (await fetch(src)).arrayBuffer())
  const context = new OfflineAudioContext(2, 1, rate)
  // decodeAudioData detaches its buffer: the bytes are ours, unless they are a view of a larger one
  const whole = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
  const buffer = await context.decodeAudioData(whole ? bytes.buffer : bytes.slice().buffer)
  return {
    sampleRate: buffer.sampleRate,
    channels: Array.from({ length: buffer.numberOfChannels }, (_, c) =>
      copy ? buffer.getChannelData(c).slice() : buffer.getChannelData(c),
    ),
  }
}
