// SPDX-License-Identifier: Apache-2.0
/**
 * Composer names (docs/spec/music-library.md, Composer names): the registry of the
 * classical composers and their names in the interface language. Pure, for the scripts
 * too; `load-composers.ts` loads the files.
 */

export interface Composer {
  id: string
  /** the canonical English or original name, as a piece's composer author and the catalogue hold it */
  name: string
  /** the name where space is tight ("Beethoven", "J. S. Bach") */
  short: string
  /** other spellings of the same person */
  aliases?: string[]
  born?: string
  died?: string
}

/** `composers/composers.json` */
export interface ComposerRegistry {
  license: string
  composers: Composer[]
}

/** `composers/i18n/<lang>.json`: per id, [full, short] */
export interface ComposerTranslations {
  license: string
  composers: Record<string, [string, string]>
}

/** A composer as shown in one language. */
export interface ShownComposer {
  composer: Composer
  full: string
  short: string
}

/** The registry's composers in one language, by canonical name and alias. */
export type ComposerNames = ReadonlyMap<string, ShownComposer>

export function composerNames(
  registry: ComposerRegistry,
  translations?: ComposerTranslations | null,
): ComposerNames {
  const names = new Map<string, ShownComposer>()
  for (const composer of registry.composers) {
    const own = translations?.composers[composer.id]
    const shown = { composer, full: own?.[0] || composer.name, short: own?.[1] || composer.short }
    for (const name of [composer.name, ...(composer.aliases ?? [])]) names.set(name, shown)
  }
  return names
}

/**
 * The shown name of a catalogue author: a registry composer in the names' language, full
 * or short; anything else (a model name), or any author before the names load, unchanged.
 */
export function composerName(
  author: string,
  names: ComposerNames | null | undefined,
  options: { short?: boolean } = {},
): string {
  const shown = names?.get(author)
  if (!shown) return author
  return options.short ? shown.short : shown.full
}

/** Every name a search should find an author by: English and shown, full and short, aliases. */
export function composerSearchWords(
  author: string,
  names: ComposerNames | null | undefined,
): string[] {
  const shown = names?.get(author)
  if (!shown) return [author]
  const { composer } = shown
  return [
    ...new Set([
      composer.name,
      composer.short,
      ...(composer.aliases ?? []),
      shown.full,
      shown.short,
    ]),
  ]
}
