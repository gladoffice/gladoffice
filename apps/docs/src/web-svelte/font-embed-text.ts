// SPDX-License-Identifier: Apache-2.0
// The shared font embedding strings (FONT_EMBED_STRINGS of @gladoffice/fonts) as Docs keys,
// for File › Document properties and File › Export › HTML (docs/spec/font-embedding.md, 2, 7).
import type { Lang, Params } from '@gladoffice/i18n'
import { format } from '@gladoffice/i18n'
import type { FONT_EMBED_STRINGS } from '@gladoffice/fonts'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'

const LIST_KEYS: Record<(typeof FONT_EMBED_STRINGS)[number], StringKey> = {
  'Embed fonts': 'appFontEmbedOn',
  'Fonts to embed': 'appFontEmbedList',
  'Reading the fonts…': 'appFontEmbedReading',
  'This document uses no fonts that can be listed.': 'appFontEmbedNone',
  'GladOffice font': 'appFontEmbedHosted',
  'Embedded in this file': 'appFontEmbedStored',
  'On this device': 'appFontEmbedDevice',
  "Allow access to this device's fonts": 'appFontEmbedAccess',
  "This browser can't read installed fonts; use Chrome, Edge or the desktop app":
    'appFontEmbedNoBrowserAccess',
  'Drawn with a compatible font; not embedded': 'appFontEmbedMetricOnly',
  'Not installed on this device': 'appFontEmbedMissing',
  '* Probably not an open font. You are responsible for having the right to embed it.':
    'appFontEmbedStar',
  'Some fonts allow embedding only for viewing, or not at all; Word and PowerPoint may then open the file read-only or not use the font.':
    'appFontEmbedStarDetails',
  'How much of each font': 'appFontEmbedScope',
  'Whole font': 'appFontEmbedScopeFont',
  'Used slices': 'appFontEmbedScopeSlices',
  'Used characters': 'appFontEmbedScopeCharacters',
}

/** The translate function the shared font components take, in `lang`. */
export function fontEmbedText(lang: Lang): (source: string, params?: Params) => string {
  return (source, params) => {
    const key = LIST_KEYS[source as keyof typeof LIST_KEYS]
    return key ? translate(lang, key, params) : format(source, params)
  }
}
