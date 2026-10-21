// SPDX-License-Identifier: Apache-2.0
// A clip's Play, Pause and Stop (docs/spec/editors.md, Video and audio): commands to its
// player at their time; nothing moves.
import type { MotionEffect } from '../registry'

const command = (id: 'play' | 'pause' | 'stop', effect: string): MotionEffect => ({
  id,
  kind: 'media',
  duration: 0,
  easing: 'linear',
  reduced: 'final',
  pptx: { effect },
  video: 'the clip is seeked to the frame time from its play command on',
})

export const play = command('play', 'mediaPlay')
export const pause = command('pause', 'mediaPause')
export const stop = command('stop', 'mediaStop')
