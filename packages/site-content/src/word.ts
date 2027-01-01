// SPDX-License-Identifier: Apache-2.0
// What a Word file says of itself, and what it has that Markdown has no form for
// (docs/spec/site-content.md, 12).
import { readDocInfo } from '@gladoffice/ooxml-repair/doc-info'
import { Pkg, textOf } from '@gladoffice/ooxml-repair/pkg'
import { attr, children, localName, walk, type El } from '@gladoffice/ooxml-repair/xml'
import { localNow } from './dates'

export interface DocumentInfo {
  title?: string
  /** the text of the paragraph in the style Title that it begins with */
  heading?: string
  description?: string
  authors?: string[]
  /** `yyyy-MM-ddTHH:mm:ss`, this device's clock */
  created?: string
}

/** in the order they are named */
export const LEFT_OUT = [
  'comments',
  'headers',
  'hidden',
  'colors',
  'columns',
  'boxes',
  'changes',
  'formulas',
] as const
export type LeftOut = (typeof LEFT_OUT)[number]

/** what an element of the text says is left out */
function leftBy(el: El): LeftOut | undefined {
  const value = attr(el, 'w:val')
  switch (localName(el)) {
    case 'vanish':
      return /^(?:0|false|off)$/.test(value ?? '') ? undefined : 'hidden'
    case 'color':
      return value && !/^(?:auto|000000)$/i.test(value) ? 'colors' : undefined
    case 'highlight':
      return value === 'none' ? undefined : 'colors'
    case 'cols':
      return Number(attr(el, 'w:num')) > 1 ? 'columns' : undefined
    case 'txbxContent':
      return 'boxes'
    case 'ins':
    case 'del':
    case 'moveFrom':
    case 'moveTo':
      return 'changes'
    case 'oMath':
      return 'formulas'
    default:
      return undefined
  }
}

const named = (el: El | undefined, name: string) =>
  el && children(el).find((each) => localName(each) === name)

const UNSEEN = ['del', 'moveFrom', 'delText', 'instrText', 'txbxContent', 'Fallback']
/** the text a reader sees once the tracked changes are accepted */
function seenText(el: El): string {
  const style = named(el, 'rPr')
  if (UNSEEN.includes(localName(el)) || (style && walk(style).some((e) => leftBy(e) === 'hidden')))
    return ''
  const kids = el.kids.filter((each) => typeof each !== 'string')
  return kids.length ? kids.map(seenText).join('') : textOf(el)
}

export function wordFacts(bytes: Uint8Array): { info: DocumentInfo; left: LeftOut[] } {
  const pkg = Pkg.open(bytes)
  const main = pkg.xml(pkg.main)
  const left = new Set((main ? walk(main) : []).map(leftBy))
  const textIn = (type: string) => pkg.targets(pkg.main, type).map((part) => pkg.xml(part))
  const has = (name: string) => (root: El | null) =>
    !!root && walk(root).some((el) => localName(el) === name)
  if (textIn('comments').some(has('comment'))) left.add('comments')
  if ([...textIn('header'), ...textIn('footer')].some((root) => root && textOf(root).trim()))
    left.add('headers')

  const first = (named(main ?? undefined, 'body')?.kids ?? []).find(
    (each): each is El => typeof each !== 'string' && !!seenText(each).trim(),
  )
  const style = named(named(first, 'pPr'), 'pStyle')
  // Word gives a built-in style an id in its own language, and the name in English
  const isTitle = textIn('styles').some(
    (root) =>
      !!root &&
      children(root).some(
        (each) =>
          attr(each, 'w:styleId') === (style && attr(style, 'w:val')) &&
          attr(named(each, 'name') ?? each, 'w:val')?.toLowerCase() === 'title',
      ),
  )
  const core = pkg.xml(pkg.targets('', 'core-properties')[0] ?? '')
  const stamp = named(core ?? undefined, 'created')
  const created = new Date(stamp ? textOf(stamp).trim() : NaN)
  const { title, description, authors } = readDocInfo(bytes)
  return {
    info: {
      ...(title?.trim() ? { title: title.trim() } : {}),
      ...(first && style && isTitle ? { heading: seenText(first).trim() } : {}),
      ...(description ? { description } : {}),
      ...(authors ? { authors: authors.map(({ name }) => name) } : {}),
      ...(Number.isNaN(created.valueOf()) ? {} : { created: localNow(created) }),
    },
    left: LEFT_OUT.filter((each) => left.has(each)),
  }
}
