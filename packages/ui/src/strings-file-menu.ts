// SPDX-License-Identifier: Apache-2.0
import en, { type FileMenuStrings } from './file-menu-locales/en'
import { optionalOnce } from './optional-load'
import { reactiveStrings } from './svelte/reactive-strings.svelte'

/**
 * The words of the File menu and quick access. They are in every editor's first open, so
 * only the shown language is fetched (docs/spec/i18n.md). The page's language is asked for as
 * this module loads, before the editor mounts, so the menu seldom shows English first.
 */
const dictionary = reactiveStrings<FileMenuStrings>(
  en,
  Object.fromEntries(
    Object.entries(
      import.meta.glob<{ default: FileMenuStrings }>([
        './file-menu-locales/*.ts',
        '!./file-menu-locales/en.ts',
      ]),
    ).map(([path, load]) => [path, optionalOnce(load)]),
  ),
)

export const loadFileMenuStrings = dictionary.stringsFor
export const fileMenuText = dictionary.text

if (typeof document !== 'undefined') void loadFileMenuStrings(document.documentElement.lang)
