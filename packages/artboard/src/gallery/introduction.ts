// SPDX-License-Identifier: Apache-2.0
// The film that introduces GladOffice stands first where a person browses films, or asks for it
// (docs/spec/template-semantics.md, Importance and the library's order). Only the gallery does
// this: an agent's first hits are candidates for the user's own video.
import { namesIndex, normalize, queryWords, words } from '@gladoffice/i18n/search-rank'
import type { TemplateLibrary } from '../host/catalog-types'

export const INTRODUCTION_FILM = 'video-gladoffice-introduction-g42102'

/** `list` with the introduction film first, when it holds it */
export function introductionFirst<T extends { id: string }>(list: T[]): T[] {
  const film = list.find(({ id }) => id === INTRODUCTION_FILM)
  return film ? [film, ...list.filter((each) => each !== film)] : list
}

/** a shorter beginning of a word is still on its way to other words ("int": interior) */
const BEGINNING = 5

/** whether `query` asks for the introduction film: by a name, or by a name's word beside its tags' */
export async function asksForIntroduction(
  library: TemplateLibrary,
  query: string,
  lang: string,
  categories?: readonly string[],
): Promise<boolean> {
  const category = library.index.find(({ id }) => id === INTRODUCTION_FILM)?.category
  if (!category || (categories && !categories.includes(category))) return false
  const [metas, named, tagged] = await Promise.all([
    library.loadCategory(category),
    library.loadNames?.(category, lang).catch(() => undefined),
    library.loadTranslatedTags?.(category).catch(() => undefined),
  ])
  const film = metas.find(({ id }) => id === INTRODUCTION_FILM)
  if (!film) return false
  const names = [
    film.name,
    ...Object.values(film.i18n ?? {}).map((each) => each.name),
    named?.[film.id],
  ].filter((name): name is string => !!name)
  const tags = [...film.tags, ...(tagged?.[film.id] ?? [])]

  if (namesIndex([[film.id, names]]).tiers(query, lang).size) return true

  const wordsOf = (texts: string[]) => texts.flatMap((text) => words(normalize(text)))
  const nameWords = wordsOf(names)
  const tagWords = wordsOf(tags)
  // Chinese writes "product introduction" as one word, which holds the name's "introduction"
  const asked = normalize(query)
  if (
    tagWords.includes(asked) &&
    nameWords.some((each) => /^\p{Script=Han}{2,}$/u.test(each) && asked.includes(each))
  )
    return true
  const inName = (word: string) =>
    nameWords.some((each) => each === word || (word.length >= BEGINNING && each.startsWith(word)))
  const wanted = queryWords(query, lang)
  return wanted.some(inName) && wanted.every((word) => inName(word) || tagWords.includes(word))
}
