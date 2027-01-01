// SPDX-License-Identifier: Apache-2.0
// Each app's Keyboard shortcuts list in every site language, on one system, as JSON on stdout
// (docs/spec/help-site.md, Guide pages). Run by scripts/help-data.ts with Bun and
// scripts/help-shortcuts-preload.mjs, once as Windows and Linux and once as a Mac
// (GLADOFFICE_SHORTCUTS_SYSTEM), so every key that depends on the system is the app's own.
// The lists are the editors' own (`shortcut-list` modules: docs/spec/editors.md, Keyboard
// shortcuts button).
import type { Lang } from '@gladoffice/i18n'
import { shortcutList as docs } from '@gladoffice/docs/src/shortcut-list.ts'
import { shortcutList as sheets } from '@gladoffice/sheets/src/chrome/shortcuts/shortcut-list.ts'
import { shortcutList as pdf } from '@gladoffice/pdf/shortcut-list'
import { shortcutList as artboard } from '@gladoffice/artboard/shortcut-list'
import { shortcutList as image } from '@gladoffice/image-editor/shortcut-list'
import { shortcutList as svg } from '@gladoffice/svg/shortcut-list'
import { shortcutList as music } from '@gladoffice/music/shortcut-list'
import { shortcutList as text } from '@gladoffice/code/shortcut-list'
import { shortcutList as audio } from '@gladoffice/audio/shortcut-list'
import { shortcutList as subtitles } from '@gladoffice/subtitles/shortcut-list'
import type { ListGroup, ShortcutApp } from '../src/help/lib/shortcuts'
import { SITE_LANGS } from '../src/lib/types'

const LISTS: Record<ShortcutApp, (lang: Lang) => Promise<ListGroup[]>> = {
  doc: docs,
  sheet: (lang) => sheets(lang),
  slides: (lang) => artboard(lang, 'deck'),
  pdf,
  design: (lang) => artboard(lang, 'design'),
  site: (lang) => artboard(lang, 'site'),
  movie: (lang) => artboard(lang, 'video'),
  image,
  svg,
  text,
  music,
  audio,
  subtitles,
}

const out: {
  lists: Record<string, Record<string, ListGroup[]>>
  sheetsInApp: Record<string, ListGroup[]>
} = {
  lists: {},
  sheetsInApp: {},
}
for (const [app, list] of Object.entries(LISTS)) {
  out.lists[app] = {}
  for (const lang of SITE_LANGS) out.lists[app][lang] = await list(lang as Lang)
}
// a GladOffice app's Spreadsheet keys, where they differ from a browser tab's
for (const lang of SITE_LANGS) out.sheetsInApp[lang] = await sheets(lang as Lang, true)
process.stdout.write(JSON.stringify(out))
