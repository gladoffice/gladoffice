// SPDX-License-Identifier: Apache-2.0
import { listHomeCategories, type HomeCategory } from './file-kind'
import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'
import { currentKind } from './renamed-kinds'
import { pageCards } from './page-cards'
import { homeCardRegistry, homePageCards, type HomePageId } from './shell-registry'

export type HomeSection = 'templates' | 'music' | 'recent'
/** a create card: an editor's, or a page card, which opens its page (shell.md, Batch convert page) */
export type HomeCard = Exclude<HomeCategory['id'], OnPage> | HomePageId
/** the editors a page card's page has instead of Home (docs/spec/viewers.md, Shell) */
type OnPage = Extract<(typeof homeCardRegistry)[number], { page: string }>['id']
export type HomeItem = HomeCard | HomeSection | 'install'
interface HomeLayout {
  version: 1
  hidden: HomeItem[]
  sections: HomeSection[]
  cards: HomeCard[]
}
export const homeLayoutKey = 'gladoffice.home.layout'
const onPage: unknown[] = homeCardRegistry.flatMap((card) => ('page' in card ? [card.id] : []))
const sectionIds: HomeSection[] = ['templates', 'music', 'recent']
/** the page cards' ids, in their order (shell-registry.ts) */
const pageCardIds: HomePageId[] = homePageCards.map(({ id }) => id)
/**
 * the create cards in their default order: the editors', then the page cards, but one with a
 * place of its own there; the 3D, SVG and Video cards only with their switches on
 * (architecture.md, Feature switches)
 */
export const listHomeCards = (
  with3d?: boolean,
  withSvg?: boolean,
  withVideo?: boolean,
): HomeCard[] => {
  const cards: HomeCard[] = listHomeCategories(with3d, withSvg, withVideo)
    .map(({ id }) => id)
    .filter((id): id is Exclude<typeof id, OnPage> => !onPage.includes(id))
  for (const card of pageCards())
    cards.splice('after' in card ? cards.indexOf(card.after) + 1 : cards.length, 0, card.id)
  return cards
}
/** read again with each layout: a page card can come in during a visit (page-cards.ts) */
let cardIds: HomeCard[] = []
/** cards added after layouts were first saved: one saved without them gets them (shell.md) */
const laterCards: HomeCard[] = ['audio', 'svg', 'scene3d', 'movie', ...pageCardIds]
const defaults = (): HomeLayout => ({
  version: 1,
  hidden: [],
  sections: [...sectionIds],
  cards: [...cardIds],
})

/**
 * every card once; a layout saved before Audio, SVG, Video and the page cards existed lacks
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

/**
 * the cards a saved layout can name that may be missing here: a switch took them out
 * (architecture.md, Feature switches), they went to a page, or this device has no use for them
 */
const switchedCards: unknown[] = [...homeCardRegistry, ...homePageCards].flatMap((card) =>
  'feature' in card || 'page' in card || 'needs' in card ? [card.id] : [],
)
/** a layout loses the cards that are missing here */
const withoutHidden = (ids: unknown) =>
  Array.isArray(ids)
    ? ids
        // a card an older version saved under a renamed id (shell.md, Stored data)
        .map(currentKind)
        .filter((id) => !switchedCards.includes(id) || cardIds.includes(id))
    : ids

export function readHomeLayout(): HomeLayout {
  cardIds = listHomeCards()
  try {
    const stored = JSON.parse(readLocalPref(homeLayoutKey) ?? 'null')
    const saved = stored && {
      ...stored,
      hidden: withoutHidden(stored.hidden),
      cards: withoutHidden(stored.cards),
    }
    if (
      saved?.version === 1 &&
      Array.isArray(saved.hidden) &&
      saved.hidden.every((id: unknown) =>
        [...cardIds, ...sectionIds, 'install'].includes(id as HomeItem),
      ) &&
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

/** with blocked storage, the current visit's choices still work */
export const writeHomeLayout = (layout: HomeLayout): void =>
  writeLocalPref(homeLayoutKey, JSON.stringify(layout))
