// SPDX-License-Identifier: Apache-2.0
/** Packing and unpacking the picker files (src/picker/types.ts): shared by the build and the entry. */
import {
  AXES,
  type Axis,
  type BrowseData,
  type BrowseFile,
  type SearchDoc,
  type SearchFile,
} from './types'

const list = (s: string) => (s ? s.split(',') : [])

/** A temperament value as one digit (value + 2); only whole numbers −2…2 fit. */
function digit(id: string, v: number): number {
  if (!Number.isInteger(v) || v < -2 || v > 2)
    throw new Error(`${id}: temperament ${v} is not a whole number from -2 to 2`)
  return v + 2
}

/** A style's pictures as one digit when they are the plain img0 ones it stands for. */
const plainPictures = (id: string, n: 0 | 1 | 2) =>
  n === 2 ? [] : [`${id}--still`, `${id}--scene`, ...(n ? [`${id}--person`] : [])]

export function packBrowse(d: BrowseData): BrowseFile {
  return {
    lang: d.lang,
    styles: d.styles.map((s) => {
      const n = s.pictures.length === 0 ? 2 : s.pictures.some((p) => p.endsWith('--person')) ? 1 : 0
      const plain = plainPictures(s.id, n).join(',') === s.pictures.join(',')
      return [
        s.id,
        s.name,
        s.category,
        s.facets.era.join(','),
        s.facets.regions.join(','),
        s.facets.uses.join(','),
        s.facets.complexity,
        AXES.map((a) => digit(s.id, s.facets.temperament[a])).join(''),
        n,
        // pictures named otherwise (another picture site) are listed
        ...(plain ? [] : [s.pictures.join(',')]),
      ] as BrowseFile['styles'][number]
    }),
    tree: d.tree,
    facets: d.facets,
    options: Object.fromEntries(
      Object.entries(d.options).map(([item, os]) => [item, os.map((o) => [o.id, o.name, o.suits])]),
    ) as BrowseFile['options'],
    ownColour: d.ownColour,
  }
}

export function unpackBrowse(f: BrowseFile): BrowseData {
  return {
    lang: f.lang,
    styles: f.styles.map(([id, name, category, era, regions, uses, complexity, t, n, named]) => ({
      id,
      name,
      category,
      facets: {
        era: list(era),
        regions: list(regions),
        uses: list(uses),
        complexity,
        temperament: Object.fromEntries(AXES.map((a, i) => [a, Number(t[i]) - 2])) as Record<
          Axis,
          number
        >,
      },
      pictures: named === undefined ? plainPictures(id, n) : list(named),
    })),
    tree: f.tree,
    facets: f.facets,
    options: Object.fromEntries(
      Object.entries(f.options).map(([item, os]) => [
        item,
        os.map(([id, name, suits]) => ({ id, name, suits })),
      ]),
    ) as BrowseData['options'],
    ownColour: f.ownColour,
  }
}

export const packSearch = (docs: SearchDoc[]): SearchFile =>
  docs.map((d) => [d.id, d.terms.map((t) => t.replace(/\|/g, ' ')).join('|')])

export const unpackSearch = (f: SearchFile): SearchDoc[] =>
  f.map(([id, terms]) => ({ id, terms: terms.split('|') }))

