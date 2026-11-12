// SPDX-License-Identifier: Apache-2.0
/**
 * The timeline's strings: the `tl…` and `prop_…` keys of the editor's dictionary
 * (`../locales/en.ts`, the one English source). The editor passes its whole dictionary as
 * the timeline's `strings`; this is the English default.
 */
import { en } from '../locales/en'

type TimelineKey = Extract<keyof typeof en, `tl${string}` | `prop_${string}`>

export const timelineStrings = Object.fromEntries(
  Object.entries(en).filter(([key]) => /^(?:tl[A-Z]|prop_)/.test(key)),
) as Record<TimelineKey, string>

export type TimelineStrings = Record<TimelineKey, string>
