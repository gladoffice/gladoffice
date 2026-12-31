// SPDX-License-Identifier: Apache-2.0
// The file's shape of tablature (docs/spec/music/format-ops.md, Tracks › Tablature).
import { z } from 'zod'
import { MAX_CAPO, MAX_STRINGS, MIN_STRINGS } from './tab'

export const tabSchema = z.strictObject({
  strings: z.array(z.number().int().min(0).max(127)).min(MIN_STRINGS).max(MAX_STRINGS),
  capo: z.number().int().min(1).max(MAX_CAPO).optional(),
})
export const stringsSchema = z
  .array(
    z
      .number()
      .int()
      .min(0)
      .max(MAX_STRINGS)
      .describe('a string of the tablature, 1-based from the top line; 0: chosen for you'),
  )
  .min(1)
  .max(16)
