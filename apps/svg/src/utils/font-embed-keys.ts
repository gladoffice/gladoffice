// SPDX-License-Identifier: Apache-2.0
// The Embed fonts list of the export dialog, kept out of text-fonts.ts (which the canvas
// loads at the editor's opening) so the SVG editor's first open does not carry it.
import '../i18n/en-late'

/** The shared font embedding list, fetched when Embed fonts first shows it. */
export const loadFontEmbedList = () => import('@gladoffice/fonts/FontEmbedList.svelte')

/** The list's English strings (FONT_EMBED_STRINGS) the SVG export shows, as editor keys. */
export const EMBED_LIST_KEYS: Readonly<Record<string, string>> = {
  'Embed fonts': 'export.text.embed',
  'Fonts to embed': 'fontEmbed.list',
  'Reading the fonts…': 'fontEmbed.reading',
  'This document uses no fonts that can be listed.': 'fontEmbed.none',
  'GladOffice font': 'fontEmbed.hosted',
  'Embedded in this file': 'fontEmbed.stored',
  'On this device': 'fontEmbed.device',
  "Allow access to this device's fonts": 'fontEmbed.allowAccess',
  "This browser can't read installed fonts; use Chrome, Edge or the desktop app":
    'fontEmbed.noBrowserAccess',
  'Drawn with a compatible font; not embedded': 'fontEmbed.metricOnly',
  'Not installed on this device': 'fontEmbed.missing',
  '* Probably not an open font. You are responsible for having the right to embed it.':
    'fontEmbed.star',
  'Some fonts allow embedding only for viewing, or not at all; Word and PowerPoint may then open the file read-only or not use the font.':
    'fontEmbed.starDetails',
  'How much of each font': 'fontEmbed.scope',
  'Whole font': 'fontEmbed.scope.font',
  'Used slices': 'fontEmbed.scope.slices',
  'Used characters': 'fontEmbed.scope.characters',
}
