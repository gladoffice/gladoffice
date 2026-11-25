// SPDX-License-Identifier: Apache-2.0
/**
 * Text fonts (docs/spec/svg-editor.md, Text): the suite's shared font picker and the
 * GladOffice fonts a drawing's text names, both loaded on first use, from our own font
 * base only (docs/spec/fonts.md).
 */
import type { Project } from '../model/types'

/** The first family of a CSS font stack, unquoted: `'Open Sans', sans-serif` → `Open Sans`. */
export function firstFamily(stack: string): string {
  const first = stack.split(',')[0]?.trim() ?? ''
  return first.replace(/^(['"])(.*)\1$/, '$2')
}

/** A picked family as a `font-family` value: quoted unless it is plain words. */
export function familyValue(family: string): string {
  return /^[A-Za-z][A-Za-z -]*$/.test(family) ? family : JSON.stringify(family)
}

/** The family, weight and characters of every text layer. */
export function textFaces(project: Project): { family: string; weight: number; text: string }[] {
  return Object.values(project.nodes).flatMap((node) =>
    node.type === 'text'
      ? [{ family: firstFamily(node.fontFamily), weight: node.fontWeight, text: node.text }]
      : [],
  )
}

/**
 * Loads the GladOffice fonts the text layers name, for the canvas; any other family
 * returns at once. Nothing is fetched for a drawing without text.
 */
export async function loadTextFonts(project: Project): Promise<void> {
  const faces = textFaces(project)
  if (faces.length === 0) return
  try {
    const { ensureFont } = await import('@gladoffice/fonts')
    await Promise.all(faces.map((face) => ensureFont(face.family, face.weight, face.text)))
  } catch {
    // offline: the text draws in the fallback font and redraws when the font arrives
  }
}

/** The shared picker, fetched on first open. */
export const loadFontPicker = () => import('@gladoffice/fonts/FontPicker.svelte')

/** The picker's English strings (FONT_PICKER_STRINGS) as editor keys; Design's filters are not shown. */
export const PICKER_KEYS: Readonly<Record<string, string>> = {
  'On this device': 'fontPicker.onDevice',
  'GladOffice fonts': 'fontPicker.gladoffice',
  'In this document': 'fontPicker.inDocument',
  'Show all fonts on this device': 'fontPicker.showAll',
  'Not available on this device': 'fontPicker.unavailable',
  'Search {count} fonts…': 'fontPicker.search',
  'No fonts match': 'fontPicker.noMatch',
  'Font family': 'props.font',
}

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
}
