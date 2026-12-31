// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import { CURVES, CURVE_RANGES } from '../curves'

export const setTrackCurveSchema = z
  .strictObject({
    op: z.literal('setTrackCurve'),
    track: z.string().min(1).describe('track id, auto tracks too'),
    param: z
      .enum(CURVES)
      .describe(
        `volume: dB added to the track's level, ${CURVE_RANGES.volume.min} (silence) to ${CURVE_RANGES.volume.max}; pan: -1 left to 1 right, in place of the track's pan`,
      ),
    section: z.string().min(1).describe('section id'),
    bar: z.number().int().min(1).describe('the first bar whose points are replaced'),
    toBar: z.number().int().min(1).optional().describe('the last bar (default: bar)'),
    points: z
      .array(
        z.strictObject({
          bar: z.number().int().min(1).optional().describe("default: the op's bar"),
          at: z.number().int().min(0).optional().describe('ticks into the bar (192 a whole), 0'),
          value: z
            .number()
            .describe(
              `volume: ${CURVE_RANGES.volume.min} to ${CURVE_RANGES.volume.max} dB; pan: -1 to 1`,
            ),
        }),
      )
      .max(2000)
      .describe('all points of these bars; [] removes them'),
  })
  .describe(
    "A track's volume or pan over time (a fade, a swell on a held note, a sweep): straight lines between points, across bars and sections; before the first and after the last point its value holds",
  )
