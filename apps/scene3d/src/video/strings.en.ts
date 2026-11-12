// SPDX-License-Identifier: Apache-2.0
/**
 * The Export video dialog's strings: the `video…` keys of the editor's dictionary
 * (`../locales/en.ts`, the one English source). The dialog takes them, together with the
 * Render picture dialog's size and format keys it shares (`VIDEO_SHARED_KEYS`), as its
 * `strings`; the editor passes its whole dictionary.
 */
import { en } from '../locales/en'
import type { RenderStrings } from '../render/strings.en'

type VideoKey = Extract<keyof typeof en, `video${string}`>

export const videoStrings = Object.fromEntries(
  Object.entries(en).filter(([key]) => /^video[A-Z]/.test(key)),
) as Record<VideoKey, string>

/** the Render picture dialog's keys the video dialog uses as they are */
export const VIDEO_SHARED_KEYS = [
  'renderSize',
  'renderPresetHd',
  'renderPresetSquare',
  'renderPresetPortrait',
  'renderPreset4k',
  'renderPresetCustom',
  'renderWidth',
  'renderHeight',
  'renderFormat',
  'renderGround',
  'renderCancel',
  'renderErrorSize',
  'renderErrorWebgl',
] as const

export type VideoStrings = Record<keyof typeof videoStrings, string> &
  Pick<RenderStrings, (typeof VIDEO_SHARED_KEYS)[number]>
