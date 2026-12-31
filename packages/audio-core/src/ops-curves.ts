// SPDX-License-Identifier: Apache-2.0
/** The `setTrackCurve` op's fields (docs/spec/audio.md, Curves); `curve-op.ts` runs it. */
import { PAN_CURVE, VOLUME_CURVE } from '@gladoffice/gladformat/curve'
import type { JsonSchema } from '@gladoffice/platform/op-catalog'
import { LIMITS } from './project-fields'

export const RANGES = { volume: VOLUME_CURVE, pan: PAN_CURVE }
const seconds = (description: string): JsonSchema => ({ type: 'number', description, minimum: 0 })

export const CURVE_OPS = {
  setTrackCurve: {
    group: 'tracks',
    fields: {
      track: {
        type: 'string',
        description: 'track id from audio_read (default: the selected track, else the first)',
      },
      param: {
        type: 'string',
        enum: Object.keys(RANGES),
        description: `volume: dB added to the track's volume, ${VOLUME_CURVE.min} (silence) to ${VOLUME_CURVE.max}; pan: -1 left to 1 right, in place of the track's pan`,
      },
      points: {
        type: 'array',
        maxItems: LIMITS.curvePoints,
        description: 'the points, in any order; [] removes them',
        items: {
          type: 'object',
          properties: {
            at: seconds('seconds on the timeline'),
            value: {
              type: 'number',
              description: `volume: ${VOLUME_CURVE.min} to ${VOLUME_CURVE.max} dB; pan: -1 to 1`,
            },
          },
          required: ['at', 'value'],
        },
      },
      from: seconds('replace only the points from here, seconds (default: the whole curve)'),
      to: seconds('to here, seconds (default: to the end)'),
    },
    required: ['param', 'points'],
  },
}
