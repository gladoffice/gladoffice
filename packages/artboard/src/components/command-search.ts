// SPDX-License-Identifier: Apache-2.0
// Command search in the artboard editors: Design, Slides, Website & App and Video
// (docs/spec/command-search.md). The shared generic adapter reads every drawn control by its
// `data-command`; what is not drawn now comes from command-search-closed.ts. Loaded on use
// from the top bar's quick-access group. Ctrl/⌘K opens this search too (it replaced the
// design editor's Commands palette, whose search words are the aliases).
import { domSource, type CommandSearchSource } from '@gladoffice/ui/command-search'
import { t } from '../i18n'
import { en } from '../i18n/en'
import { locale } from '../i18n/locale.svelte'
import { DESTRUCTIVE, notDrawn, revealNotDrawn } from './command-search-closed'

export interface ArtboardSearchContext {
  /** the top bar (the File row): the editor is found from it */
  bar: () => HTMLElement | undefined
  /** whether the host has libraries (`EditorConfig.openLibrary`): their buttons show only then */
  libraries: boolean
}

/** drawn controls that are no command of their own: the canvas, rows and tiles of lists */
const SKIP = [
  '[data-command^="canvas."]',
  // the website preview's drag handles on the canvas
  '[data-command^="responsive.preview."]',
  'input[type="file"]',
  '[data-command="panel.templates.apply"]',
  '[data-command="panel.text.font-combination"]',
  '[data-command="panel.uploads.insert"]',
  '[data-command="panel.uploads.Remove upload"]',
  '[data-command="panel.icons.insert"]',
  '[data-command^="panel.layers."]',
].join(', ')

export function source(context: ArtboardSearchContext): CommandSearchSource {
  const root = () => context.bar()?.closest('.gladoffice-artboard')
  return domSource({
    editor: 'artboard',
    root,
    dictionaries: () =>
      locale.current === 'en'
        ? []
        : [[Object.fromEntries(Object.keys(en).map((key) => [key, t(key)])), en]],
    noRun: [...DESTRUCTIVE, 'zoom.level'],
    skip: SKIP,
    more: () => notDrawn(root(), context.libraries),
    reveal: (id) => revealNotDrawn(root(), id),
  })
}
