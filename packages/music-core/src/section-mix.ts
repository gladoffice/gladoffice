// SPDX-License-Identifier: Apache-2.0
/**
 * A section's mix in the file (docs/spec/music/score-model.md, Section mix; format-ops.md,
 * set_section_mix): per track its level, mute and tail cut, and the section's own cut.
 */
import { z } from 'zod'
import { SECTION_GAIN_RANGE, type Section } from './model'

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

/** The section's mix fields as `serialize` writes them, tracks in `order`. */
export function writeSectionMix(
  s: Section,
  order: <T>(record: Record<string, T>) => Record<string, T>,
): Partial<Pick<Section, 'mix' | 'cutTails'>> {
  return {
    ...(s.mix
      ? {
          mix: Object.fromEntries(
            Object.entries(order(s.mix)).map(([k, v]) => [
              k,
              {
                ...(v.gainDb !== undefined ? { gainDb: v.gainDb } : {}),
                ...(v.mute ? { mute: v.mute } : {}),
                ...(v.cutTails ? { cutTails: v.cutTails } : {}),
              },
            ]),
          ),
        }
      : {}),
    ...(s.cutTails ? { cutTails: s.cutTails } : {}),
  }
}
