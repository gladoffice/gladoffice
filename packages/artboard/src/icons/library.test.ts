// SPDX-License-Identifier: Apache-2.0
// Library icons (docs/spec/editors.md, Icons).
import { describe, expect, it } from 'vitest'
import type {
  ArtboardDocument,
  GeneratedIcon,
  IconLibrary,
  IconWeight,
  ImageElement,
} from '../types'
import { ICON_WEIGHTS } from '../types'
import { createDocument } from '../utils/factory'
import { createIconImage } from '../utils/generated'
import { FEATURED_ICONS } from '../components/panels/featuredIcons'
import { iconMarkup, iconNames, loadLucide, regenerateIcons } from './library'

const decode = (src: string) => decodeURIComponent(src.split(',')[1]!)

describe('icon geometry', () => {
  it('iconMarkup returns lucide and phosphor geometry for every weight', async () => {
    const lucide = await iconMarkup('lucide', 'arrow-up-right')
    expect(lucide).toEqual({ markup: expect.stringContaining('<path'), viewBox: '0 0 24 24' })
    // the six weights' chunks load side by side, not one after the other
    const acorns = await Promise.all(
      ICON_WEIGHTS.map((weight) => iconMarkup('phosphor', 'acorn', weight)),
    )
    for (const [i, weight] of ICON_WEIGHTS.entries()) {
      const g = acorns[i]
      expect(g, weight).not.toBeNull()
      expect(g!.viewBox).toBe('0 0 256 256')
      expect(g!.markup.startsWith('<g fill="currentColor" stroke="none"><path')).toBe(true)
      expect(g!.markup).not.toContain('<svg')
      // only duotone has the accent layer, which loses Phosphor's own opacity
      expect(g!.markup.includes('data-accent=""'), weight).toBe(weight === 'duotone')
      expect(g!.markup).not.toContain('opacity')
    }
    // the weights differ
    const regular = await iconMarkup('phosphor', 'acorn', 'regular')
    const bold = await iconMarkup('phosphor', 'acorn', 'bold')
    expect(regular!.markup).not.toBe(bold!.markup)
    expect((await iconNames('phosphor', 'regular')).length).toBeGreaterThan(1500)
    // Six weights of about 1,500 raw SVG modules each, transformed side by side: loaded one
    // after the other they took the whole 180 s on a loaded machine (2026-11-12).
  }, 180_000)

  it('every featured icon is in the Lucide set under its own name', async () => {
    const icons = await loadLucide(FEATURED_ICONS)
    expect(FEATURED_ICONS.filter((name) => !icons[name])).toEqual([])
    // still one name an icon
    expect(new Set(Object.values(icons)).size).toBe(Object.keys(icons).length)
  })

  it('iconMarkup returns null for an unknown icon', async () => {
    expect(await iconMarkup('lucide', 'no-such-icon')).toBeNull()
    expect(await iconMarkup('phosphor', 'no-such-icon', 'bold')).toBeNull()
    expect(await iconMarkup('phosphor', '../../etc', 'regular')).toBeNull()
  })

  it('icon names in words or kebab case are the same icon', async () => {
    expect(await iconMarkup('lucide', 'arrow up right')).toEqual(
      await iconMarkup('lucide', 'arrow-up-right'),
    )
    // what the inserter has written for Lucide's "AArrowDown" and "Grid3x3"
    expect(await iconMarkup('lucide', 'aarrow down')).not.toBeNull()
    expect(await iconMarkup('lucide', 'grid 3x3')).not.toBeNull()
    expect(await iconMarkup('phosphor', 'Arrow Up Right', 'thin')).toEqual(
      await iconMarkup('phosphor', 'arrow-up-right', 'thin'),
    )
  })
})

const lucideStar = (): Omit<GeneratedIcon, 'kind'> => ({
  name: 'star',
  markup: '<path d="M0 0"/>',
  color: '#ff0000',
  strokeWidth: 2,
})

/** A fake loader: every icon is one path naming its library and weight. */
const fake = async (library: IconLibrary, name: string, weight?: IconWeight) =>
  name === 'missing'
    ? null
    : {
        markup: `<path d="${library} ${name} ${weight ?? 'regular'}"/>`,
        viewBox: library === 'phosphor' ? '0 0 256 256' : '0 0 24 24',
      }

function docWithIcons() {
  const doc = createDocument({ width: 100, height: 100 })
  const a = createIconImage({ ...lucideStar(), library: 'phosphor', weight: 'bold' })
  const b = createIconImage({ ...lucideStar(), name: 'missing', library: 'phosphor' })
  const c = createIconImage(lucideStar())
  const inGroup = createIconImage({ ...lucideStar(), library: 'phosphor', weight: 'duotone' })
  doc.pages[0]!.elements.push(a, b, c, {
    id: 'grp',
    type: 'group',
    x: 0,
    y: 0,
    width: 160,
    height: 160,
    rotation: 0,
    opacity: 1,
    children: [inGroup],
  })
  return { doc, a, b, c, inGroup }
}

const icon = (doc: ArtboardDocument, id: string): ImageElement => {
  let found: ImageElement | undefined
  const visit = (els: ArtboardDocument['pages'][number]['elements']) => {
    for (const el of els) {
      if (el.id === id) found = el as ImageElement
      if (el.type === 'group') visit(el.children)
    }
  }
  for (const page of doc.pages) visit(page.elements)
  return found!
}

describe('regenerating icons', () => {
  it('regenerateIcons rewrites the listed icons and leaves the input alone', async () => {
    const { doc, a, c, inGroup } = docWithIcons()
    const before = JSON.stringify(doc)
    const next = await regenerateIcons(doc, [a.id, inGroup.id], fake)
    expect(JSON.stringify(doc)).toBe(before)
    expect(icon(next, a.id).generated).toMatchObject({
      markup: '<path d="phosphor star bold"/>',
      viewBox: '0 0 256 256',
    })
    expect(decode(icon(next, a.id).src)).toContain('viewBox="0 0 256 256"')
    expect(icon(next, inGroup.id).generated).toMatchObject({
      markup: '<path d="phosphor star duotone"/>',
    })
    // not listed: unchanged
    expect(icon(next, c.id)).toBe(icon(doc, c.id))
  })

  it('regenerateIcons keeps an icon the loader does not find', async () => {
    const { doc, b } = docWithIcons()
    const next = await regenerateIcons(doc, [b.id], fake)
    expect(icon(next, b.id).generated).toEqual(icon(doc, b.id).generated)
    expect(icon(next, b.id).src).toBe(icon(doc, b.id).src)
  })

  it('a lucide icon takes its line weight from its weight', async () => {
    const doc = createDocument({ width: 100, height: 100 })
    const thin = createIconImage({ ...lucideStar(), weight: 'thin' })
    const bold = createIconImage({ ...lucideStar(), weight: 'bold', viewBox: '0 0 256 256' })
    doc.pages[0]!.elements.push(thin, bold)
    const next = await regenerateIcons(doc, [thin.id, bold.id], fake)
    expect(icon(next, thin.id).generated).toMatchObject({ strokeWidth: 1 })
    expect(icon(next, bold.id).generated).toMatchObject({ strokeWidth: 2.75 })
    // Lucide's own grid is the default: no viewBox is stored
    expect((icon(next, bold.id).generated as GeneratedIcon).viewBox).toBeUndefined()
    expect(decode(icon(next, thin.id).src)).toContain('stroke-width="1"')
  })
})
