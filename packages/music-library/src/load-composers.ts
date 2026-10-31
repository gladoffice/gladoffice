// SPDX-License-Identifier: Apache-2.0
/**
 * Loads the composers' names (docs/spec/music-library.md, Composer names): the registry and
 * each language's names are chunks of their own, fetched on first use. Home's Music strip
 * imports this file alone (`@gladoffice/music-library/composers`).
 */
import {
  composerNames,
  type ComposerNames,
  type ComposerRegistry,
  type ComposerTranslations,
} from './composers'

const registryFile = import.meta.glob<ComposerRegistry>('../composers/composers.json', {
  import: 'default',
})
const translationFiles = import.meta.glob<ComposerTranslations>('../composers/i18n/*.json', {
  import: 'default',
})

/** The composers' names in `lang`; English (the registry's own names) for `en` or a language without a file. */
export async function loadComposerNames(lang: string): Promise<ComposerNames> {
  // outside Vite (the CLI bundle) there are no chunks: the authors stay as written
  const loadRegistry = registryFile['../composers/composers.json']
  if (!loadRegistry) return new Map()
  const registry = await loadRegistry()
  const load = translationFiles[`../composers/i18n/${lang}.json`]
  const translations = load ? await load().catch(() => null) : null
  return composerNames(registry, translations)
}

export { composerName, type ComposerNames } from './composers'
