// SPDX-License-Identifier: Apache-2.0
import { listHomeCategories, type HomeCategory } from './file-kind'

export type HomeSection = 'templates' | 'music' | 'recent'
/** a create card: an editor's, or Other viewers, which opens the viewers page (viewers.md) */
export type HomeCard = HomeCategory['id'] | 'viewers'
export type HomeItem = HomeCard | HomeSection | 'install'
interface HomeLayout {
  version: 1
  hidden: HomeItem[]
  sections: HomeSection[]
  cards: HomeCard[]
}
const homeLayoutKey = 'gladoffice-home-layout'
const sectionIds: HomeSection[] = ['templates', 'music', 'recent']
/**
 * the create cards in their default order: the editors', then Other viewers last; the 3D
 * card only with 3D on (docs/spec/scene3d.md, Feature switch)
 */
export const listHomeCards = (with3d?: boolean): HomeCard[] => [
  ...listHomeCategories(with3d).map(({ id }) => id),
  'viewers',
]
export const homeCards = listHomeCards()
const itemIds = [...homeCards, ...sectionIds, 'install']
const cardIds = homeCards
/** cards added after layouts were first saved: one saved without them gets them (shell.md) */
const laterCards: HomeCard[] = ['audio', 'svg', 'scene3d', 'movie', 'viewers']
const defaults = (): HomeLayout => ({
  version: 1,
  hidden: [],
  sections: [...sectionIds],
  cards: [...cardIds],
})

/**
 * every card once; a layout saved before Audio, SVG, Video and Other viewers existed lacks
 * only those (`withLaterCards` puts them in)
 */
const validCards = (cards: unknown[]) =>
  new Set(cards).size === cards.length &&
  cards.every((id) => cardIds.includes(id as HomeCard)) &&
  cardIds.every((id) => cards.includes(id) || laterCards.includes(id))

/** each missing card after the card before it in the default order, as Music joins sections */
function withLaterCards(cards: HomeCard[]): HomeCard[] {
  const result = [...cards]
  for (const id of cardIds)
    if (!result.includes(id)) {
      const before = cardIds[cardIds.indexOf(id) - 1]
      result.splice(before ? result.indexOf(before) + 1 : 0, 0, id)
    }
  return result
}

/** every section once; a layout saved before Music existed lacks only it */
const validSections = (sections: unknown[]) =>
  new Set(sections).size === sections.length &&
  sections.every((id) => sectionIds.includes(id as HomeSection)) &&
  (sections.length === sectionIds.length ||
    (sections.length === sectionIds.length - 1 && !sections.includes('music')))

/** Music joins a layout saved before it existed right after Templates (shell.md, Home choices). */
const withMusic = (sections: HomeSection[]): HomeSection[] =>
  sections.includes('music')
    ? sections
    : sections.flatMap((id) => (id === 'templates' ? ['templates', 'music'] : [id]))

/** a layout saved by a build with 3D loses its 3D card in one without (scene3d.md, Feature switch) */
const withoutHidden = (ids: unknown) =>
  Array.isArray(ids) ? ids.filter((id) => id !== 'scene3d' || cardIds.includes(id)) : ids

export function readHomeLayout(): HomeLayout {
  try {
    const stored = JSON.parse(localStorage.getItem(homeLayoutKey) ?? 'null')
    const saved = stored && {
      ...stored,
      hidden: withoutHidden(stored.hidden),
      cards: withoutHidden(stored.cards),
    }
    if (
      saved?.version === 1 &&
      Array.isArray(saved.hidden) &&
      saved.hidden.every((id: unknown) => itemIds.includes(id as HomeItem)) &&
      new Set(saved.hidden).size === saved.hidden.length &&
      Array.isArray(saved.sections) &&
      validSections(saved.sections) &&
      Array.isArray(saved.cards) &&
      validCards(saved.cards)
    )
      return { ...saved, sections: withMusic(saved.sections), cards: withLaterCards(saved.cards) }
  } catch {
    // Blocked storage and invalid JSON use the default layout for this visit.
  }
  return defaults()
}

export function writeHomeLayout(layout: HomeLayout): void {
  try {
    localStorage.setItem(homeLayoutKey, JSON.stringify(layout))
  } catch {
    // The current visit's choices still work when browser storage is blocked.
  }
}
