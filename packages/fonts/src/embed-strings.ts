// SPDX-License-Identifier: Apache-2.0
import type { EmbedStatus, FontEmbedScope } from '@gladoffice/platform/font-embed'

/**
 * The English source of every string the font embedding list shows
 * (docs/spec/font-embedding.md, 2 and 3). Like FONT_PICKER_STRINGS, the package carries no
 * translations: hosts translate these through their own dictionaries.
 */
export const FONT_EMBED_STRINGS = [
  'Embed fonts',
  'Fonts to embed',
  'Reading the fonts…',
  'This document uses no fonts that can be listed.',
  'GladOffice font',
  'Embedded in this file',
  'On this device',
  "Allow access to this device's fonts",
  "This browser can't read installed fonts; use Chrome, Edge or the desktop app",
  'Drawn with a compatible font; not embedded',
  'Not installed on this device',
  '* Probably not an open font. You are responsible for having the right to embed it.',
  'Some fonts allow embedding only for viewing, or not at all; Word and PowerPoint may then open the file read-only or not use the font.',
  'How much of each font',
  'Whole font',
  'Used slices',
  'Used characters',
] as const

export type FontEmbedString = (typeof FONT_EMBED_STRINGS)[number]

/** What a row says about its status (the access button's label for `no-access`). */
export const EMBED_STATUS_TEXT: Record<EmbedStatus, FontEmbedString> = {
  hosted: 'GladOffice font',
  stored: 'Embedded in this file',
  device: 'On this device',
  'no-access': "Allow access to this device's fonts",
  'no-browser-access':
    "This browser can't read installed fonts; use Chrome, Edge or the desktop app",
  'metric-only': 'Drawn with a compatible font; not embedded',
  missing: 'Not installed on this device',
}

/** The scope choice's labels (section 3). */
export const SCOPE_TEXT: Record<FontEmbedScope, FontEmbedString> = {
  font: 'Whole font',
  slices: 'Used slices',
  characters: 'Used characters',
}
