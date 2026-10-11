// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Picture recolour effects (docs/spec/pptx-picture-recolor.md) as the page and the SVG
// export draw them.
import { flushSync, mount, unmount } from 'svelte'
import { describe, expect, it } from 'vitest'
import { pageToSvg } from '../../export/svg'
import { createDocument, createImage } from '../../utils/factory'
import ElementNode from './ElementNode.svelte'

const PNG = 'data:image/png;base64,iVBORw0KGgo='
const duotone = () =>
  createImage({
    src: PNG,
    width: 200,
    height: 100,
    recolor: { kind: 'duotone', colors: ['#000080', '#ffcc00'] },
  })

describe('picture recolour', () => {
  it('a recoloured picture draws through a filter of its own on the page', () => {
    const host = document.body.appendChild(document.createElement('div'))
    const a = duotone()
    const b = { ...duotone(), recolor: { kind: 'grayscale' as const } }
    const plain = createImage({ src: PNG, width: 200, height: 100 })
    const apps = [a, b, plain].map((el) => mount(ElementNode, { target: host, props: { el } }))
    flushSync()
    const filters = [...host.querySelectorAll('filter')]
    expect(filters).toHaveLength(2)
    const ids = filters.map((f) => f.id)
    expect(new Set(ids).size).toBe(2)
    expect(filters[0]!.querySelector('feComponentTransfer')).not.toBeNull()
    const images = [...host.querySelectorAll('img')]
    // the style reads back as url(#id) or url("#id")
    const target = (img: HTMLImageElement) => /url\("?#([^")]+)"?\)/.exec(img.style.filter)?.[1]
    expect(target(images[0]!)).toBe(ids[0])
    expect(target(images[1]!)).toBe(ids[1])
    expect(images[2]!.style.filter).toBe('')
    // an adjustment applies after the recolour
    const adjusted = { ...duotone(), filters: { ...a.filters, brightness: 120 } }
    const app = mount(ElementNode, { target: host, props: { el: adjusted } })
    flushSync()
    expect([...host.querySelectorAll('img')].at(-1)!.style.filter).toMatch(
      /^url\("?#[^)]+"?\) brightness\(120%\)$/,
    )
    for (const x of [...apps, app]) void unmount(x)
    host.remove()
  })

  it('the svg export recolours a picture through a filter in its defs', () => {
    const doc = createDocument({ width: 800, height: 600 })
    doc.pages[0]!.elements.push(duotone(), {
      ...duotone(),
      recolor: { kind: 'biLevel', threshold: 2 } as never,
    })
    const svg = new DOMParser().parseFromString(pageToSvg(doc, 0), 'image/svg+xml')
    const filter = svg.querySelector('defs filter feComponentTransfer')?.parentElement
    expect(filter?.id).toBeTruthy()
    const images = [...svg.querySelectorAll('image')]
    expect(images[0]!.getAttribute('filter')).toBe(`url(#${filter!.id})`)
    // an invalid effect (threshold above 1) draws the picture as it is
    expect(images[1]!.getAttribute('filter')).toBeNull()
  })
})
