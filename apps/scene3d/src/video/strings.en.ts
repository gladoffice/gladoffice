// SPDX-License-Identifier: Apache-2.0
/**
 * The Export video dialog's strings (English source). The lead merges these keys into
 * `../locales/en.ts`; the dialog takes them, together with the Render picture dialog's
 * size and format keys it shares (`VIDEO_SHARED_KEYS`), as its `strings`.
 */
import type { RenderStrings } from '../render/strings.en'

export const videoStrings = {
  videoTitle: 'Export video',
  videoFrameRate: 'Frame rate',
  videoFps: '{fps} frames a second',
  videoRange: 'Part',
  videoRangeWhole: 'Whole animation, {seconds} s',
  videoRangePart: 'From – to',
  videoFrom: 'From (s)',
  videoTo: 'To (s)',
  videoGifShort: 'GIF only for parts up to {seconds} s',
  videoNoFormat: 'This browser cannot write videos. Try a recent Chrome, Edge or Safari.',
  videoStart: 'Export',
  videoWorking: 'Exporting… {percent} %',
  videoProgress: 'Export progress',
  videoErrorRange: 'Choose a part that ends after it starts, within the animation.',
  videoErrorEncode: 'This browser could not write the video in this format.',
  videoFailed: 'The video could not be exported.',
} as const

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
