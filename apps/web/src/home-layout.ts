// SPDX-License-Identifier: Apache-2.0
import { homeCategories } from './file-kind'

export type HomeSection = 'templates' | 'recent'
export type HomeItem = (typeof homeCategories)[number]['id'] | HomeSection | 'install'
export interface HomeLayout {
  version: 1
  hidden: HomeItem[]
  sections: HomeSection[]
}
export const homeLayoutKey = 'gladoffice-home-layout'
const itemIds = [...homeCategories.map(({ id }) => id), 'templates', 'recent', 'install']
const defaults = (): HomeLayout => ({ version: 1, hidden: [], sections: ['templates', 'recent'] })

export function readHomeLayout(): HomeLayout {
  try {
    const saved = JSON.parse(localStorage.getItem(homeLayoutKey) ?? 'null')
    if (
      saved?.version === 1 &&
      Array.isArray(saved.hidden) &&
      saved.hidden.every((id: unknown) => itemIds.includes(id as HomeItem)) &&
      new Set(saved.hidden).size === saved.hidden.length &&
      Array.isArray(saved.sections) &&
      saved.sections.length === 2 &&
      saved.sections.includes('templates') &&
      saved.sections.includes('recent')
    )
      return saved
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
