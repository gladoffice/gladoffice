// SPDX-License-Identifier: Apache-2.0
// What is still a template's sample (docs/spec/template-semantics.md, Samples): an element that
// comes in with a template gets an id ending in a print of what it holds, and is a sample while
// the print fits. Whatever else a document holds is the person's.
import { fnv1a } from '../animation/random'
import type { CanvasElement, ImageElement, Page, TextElement } from '../types'
import { uid } from './id'

const STAMPED = /^[A-Za-z0-9]{10}_[0-9a-z]{7}$/

/** the fields, at any depth, that hold something; the others are place and look */
const HOLDS = (
  'text rows cells chart categories series name values title axisTitles category value ' +
  'label options code src fillImage'
).split(' ')

function held(of: CanvasElement | Page): string {
  if ('elements' in of) return of.notes ?? ''
  const el = of as Partial<TextElement> & Pick<ImageElement, 'generated' | 'picture'>
  // a style swaps ornaments, textures and icons for its own, and a field or formula counts itself
  const swapped =
    of.type !== 'text' &&
    /^(ornament|texture)$/.test(of.deco ?? '') &&
    !(of.type === 'image' && !of.picture && !of.src.startsWith('data:image/svg+xml;charset'))
  if (
    (swapped || el.generated || el.field || el.calc) &&
    !el.custom?.some((k) => /^(generated|picture|fillImage)$/.test(k))
  )
    return el.generated?.kind === 'qr' ? el.generated.text : ''
  // not a link to a page: that goes with its page, whoever's the element is
  const all = JSON.stringify(of, HOLDS) + (el.link && 'url' in el.link ? el.link.url : '')
  // a picture by its ends: hashing megabytes on every question would be felt
  return all.length < 9000 ? all : all.length + all.slice(0, 4000) + all.slice(-4000)
}

const print = (of: CanvasElement | Page) => fnv1a(held(of)).toString(36).padStart(7, '0')

/** the id of an element or page that comes in with a template: every way in gives it */
export const sampleId = (of: CanvasElement | Page): string => `${uid()}_${print(of)}`

/** as it came with its template; of a page, its notes. Any id not made here is the person's */
export const isSample = (of: CanvasElement | Page): boolean =>
  STAMPED.test(of.id) && of.id.endsWith(print(of))

/** a new id for a copy that is what its original is: a page's copy holds the same samples */
export const copyId = ({ id }: { id: string }): string =>
  uid() + (STAMPED.test(id) ? id.slice(10) : '')

const REST = '_rest'

/** the id of the page after `id` for what had no room on it */
export const restId = (id: string): string => id + REST

/** the page of `ids` that page `id` was made for, by an earlier template; else `id` */
export function mainPage(ids: ReadonlySet<string>, id: string): string {
  const up = id.endsWith(REST) ? mainPage(ids, id.slice(0, -REST.length)) : ''
  return ids.has(up) ? up : id
}
