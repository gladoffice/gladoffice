// SPDX-License-Identifier: Apache-2.0
import { homeCategories } from './file-kind'

export type HomeSection = 'templates' | 'music' | 'recent'
export type HomeCard = (typeof homeCategories)[number]['id']
export type HomeItem = HomeCard | HomeSection | 'install'
interface HomeLayout {
  version: 1
  hidden: HomeItem[]
  sections: HomeSection[]
  cards: HomeCard[]
}
const homeLayoutKey = 'gladoffice-home-layout'
const sectionIds: HomeSection[] = ['templates', 'music', 'recent']
const itemIds = [...homeCategories.map(({ id }) => id), ...sectionIds, 'install']
const cardIds = homeCategories.map(({ id }) => id)
const defaults = (): HomeLayout => ({
  version: 1,
  hidden: [],
  sections: [...sectionIds],
  cards: [...cardIds],
})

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

export function readHomeLayout(): HomeLayout {
  try {
    const saved = JSON.parse(localStorage.getItem(homeLayoutKey) ?? 'null')
    if (
      saved?.version === 1 &&
      Array.isArray(saved.hidden) &&
      saved.hidden.every((id: unknown) => itemIds.includes(id as HomeItem)) &&
      new Set(saved.hidden).size === saved.hidden.length &&
      Array.isArray(saved.sections) &&
      validSections(saved.sections) &&
      Array.isArray(saved.cards) &&
      saved.cards.length === cardIds.length &&
      cardIds.every((id) => saved.cards.includes(id))
    )
      return { ...saved, sections: withMusic(saved.sections) }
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
