// SPDX-License-Identifier: Apache-2.0
// The curves' part of the file schema, apart from curves.ts: the render Worker reads curves and
// would take all of zod along (23 KB Brotli of the first open).
import { z } from 'zod'
import { CURVE_RANGES, MAX_BAR_POINTS, type CurveName } from './curves'

const pointsSchema = (name: CurveName) =>
  z
    .array(
      z.strictObject({
        at: z.number().int().min(0),
        value: z.number().min(CURVE_RANGES[name].min).max(CURVE_RANGES[name].max),
      }),
    )
    .min(1)
    .max(MAX_BAR_POINTS)
    .optional()

/** The curves in a bar of the file, by track id. */
export const barCurvesSchema = z
  .record(z.string(), z.strictObject({ volume: pointsSchema('volume'), pan: pointsSchema('pan') }))
  .optional()
