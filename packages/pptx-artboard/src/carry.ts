// SPDX-License-Identifier: Apache-2.0
// Saving onto the original: what differs between two written versions of a shape, carried into
// the shape's own XML (docs/spec/pptx-mapping.md, A changed shape keeps its own XML).
import { order, slotOf } from '@gladoffice/ooxml-repair/rules'
import {
  attr,
  children,
  insertChild,
  make,
  parse,
  removeAttr,
  removeEl,
  serialize,
  setAttr,
  type El,
} from '@gladoffice/ooxml-repair/xml'

/** What says "none" of a property: without it the shape would take one from its placeholder, its
 * list level or its style. A property not named here is taken out. */
const NONE: Record<string, string> = {
  'a:rPr@cap': 'none',
  'a:rPr@spc': '0',
  'a:rPr@baseline': '0',
  'a:pPr@rtl': '0',
  'a:pPr@marL': '0',
  'a:pPr@indent': '0',
  'a:pPr@lvl': '0',
  'a:bodyPr@anchor': 't',
  'a:bodyPr@vert': 'horz',
  'a:bodyPr@numCol': '1',
  'a:ln@cap': 'flat',
  'a:ln@cmpd': 'sng',
  'a:solidFill': '<a:noFill/>',
  'a:gradFill': '<a:noFill/>',
  'a:pattFill': '<a:noFill/>',
  'a:blipFill': '<a:noFill/>',
  'a:ln': '<a:ln><a:noFill/></a:ln>',
  'a:prstDash': '<a:prstDash val="solid"/>',
  'a:headEnd': '<a:headEnd type="none"/>',
  'a:tailEnd': '<a:tailEnd type="none"/>',
  'a:effectLst': '<a:effectLst/>',
  'a:prstTxWarp': '<a:prstTxWarp prst="textNoShape"><a:avLst/></a:prstTxWarp>',
  'a:spAutoFit': '<a:noAutofit/>',
  'a:normAutofit': '<a:noAutofit/>',
  'a:spcBef': '<a:spcBef><a:spcPts val="0"/></a:spcBef>',
  'a:spcAft': '<a:spcAft><a:spcPts val="0"/></a:spcAft>',
  'a:buChar': '<a:buNone/>',
  'a:buAutoNum': '<a:buNone/>',
}
/** elements that say only what is not inherited: one with a single property is whole */
const PARTIAL = new Set(['a:ln', 'a:bodyPr', 'a:pPr', 'a:rPr'])

const base = (el: El) => (el.name === 'a:endParaRPr' ? 'a:rPr' : el.name)

const attrsOf = (el: El | undefined) =>
  [...(el?.open.matchAll(/\s([\w:.-]+)\s*=\s*(?:"[^"]*"|'[^']*')/g) ?? [])]
    .map((m) => m[1]!)
    .filter((name) => !name.startsWith('xmlns'))

/** The element `xml` of the part whose XML starts with `head`, which declares its prefixes. */
export function parseIn(head: string, xml: string): El | undefined {
  const names = /<[\w:]+((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*>/.exec(head)?.[1] ?? ''
  const root = parse(`<part${names}>${xml}</part>`)?.root
  return root && children(root)[0]
}

export function insertedFirst(parent: El, markup: string): El {
  const el = make(parent, markup)
  insertChild(parent, el, 0)
  return el
}

/** Puts the element `markup` says in its place among the children of `parent`. */
export function put(parent: El, markup: string): El {
  const el = make(parent, markup)
  const ranked = typeof slotOf(base(parent), el.name) === 'number'
  insertChild(parent, el, ranked ? 0 : parent.kids.length)
  order(parent)
  return el
}

/** Writes the attributes that differ from `was` to `now` on `to`. */
export function carryAttrs(to: El, was: El | undefined, now: El | undefined): void {
  for (const name of new Set([...attrsOf(was), ...attrsOf(now)])) {
    const next = now && attr(now, name)
    if (next === (was && attr(was, name))) continue
    const value = next ?? NONE[`${base(to)}@${name}`]
    if (value === undefined) removeAttr(to, name)
    else setAttr(to, name, value)
  }
}

/** the children of a properties element by their place in it; a colour is a fill's only child */
const slots = (el: El | undefined) =>
  new Map((el ? children(el) : []).map((k) => [colours(el!) ? 0 : slotOf(base(el!), k.name), k]))
const colours = (el: El) => el.name === 'a:solidFill'

/** Writes what differs from `was` to `now` into `to`, the same element in the file, which says more
 * than these two. A shape's `a:xfrm` is left alone: its box moves by the change (`moveFrame`). */
export function carry(to: El, was: El | undefined, now: El | undefined): void {
  carryAttrs(to, was, now)
  const [own, before, after] = [slots(to), slots(was), slots(now)]
  for (const slot of new Set([...before.keys(), ...after.keys()])) {
    const [old, next, have] = [before.get(slot), after.get(slot), own.get(slot)]
    if (next?.name === 'a:xfrm' || (old && next && serialize(old) === serialize(next))) continue
    const kind = have && old?.name === next?.name && next
    const inside = colours(to)
      ? kind && attr(old!, 'val') === attr(kind, 'val')
      : kind && have.name === kind.name && (colours(kind) || kind.name === 'a:effectLst')
    if (next && PARTIAL.has(next.name)) carry(have ?? put(to, `<${next.name}/>`), old, next)
    else if (have && inside) carry(have, old, next)
    else {
      const markup = next ? serialize(next) : NONE[old!.name]
      if (have) removeEl(have)
      if (markup) put(to, markup)
    }
  }
}
