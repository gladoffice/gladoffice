// SPDX-License-Identifier: Apache-2.0
/**
 * A section's mix in the file (docs/spec/music/score-model.md, Section mix; format-ops.md,
 * set_section_mix): the zod fields of per track level, mute and tail cut, and the section's own cut.
 */
import { z } from 'zod'
import { SECTION_GAIN_RANGE } from './model'

export const sectionMixFields = {
  mix: z
    .record(
      z.string(),
      z.strictObject({
        gainDb: z.number().min(SECTION_GAIN_RANGE.min).max(SECTION_GAIN_RANGE.max).optional(),
        mute: z.literal(true).optional(),
        cutTails: z.literal(true).optional(),
      }),
    )
    .optional(),
  cutTails: z.literal(true).optional(),
}
