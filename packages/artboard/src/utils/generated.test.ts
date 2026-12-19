// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { describe, expect, it } from 'vitest'
import type { ImageElement } from '../types'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { createIconImage, createQrImage, qrSrc } from './generated'
import { designPalette, mapDocColors, replaceColorFn } from './recolor'
import { createDocument } from './factory'

const decode = (src: string) => decodeURIComponent(src.split(',')[1])

describe('generated images', () => {
  it('encodes QR codes (including non-ASCII text) as crisp SVG', () => {
    const svg = decode(
      qrSrc({ kind: 'qr', text: 'https://例子.cn/ü', color: '#111111', background: '#ffffff' }),
    )
    expect(svg).toContain('<path d="M')
    expect(svg).toContain('fill="#111111"')
    expect(svg).toContain('shape-rendering="crispEdges"')
  })

  it('recolors icons through the whole-design color tools', () => {
    const doc = createDocument({ width: 100, height: 100 })
    const icon = createIconImage({
      name: 'star',
      markup: '<path d="M0 0"/>',
      color: '#ff0000',
      strokeWidth: 2,
    })
    doc.pages[0].elements.push(icon)
    mapDocColors(doc, replaceColorFn('#ff0000', '#0000ff'))
    const el = doc.pages[0].elements[0]
    expect(el.type === 'image' && el.generated?.color).toBe('#0000ff')
    expect(el.type === 'image' && decode(el.src)).toContain('stroke="#0000ff"')
  })

  it('QR images keep their recipe', () => {
    const qr = createQrImage({ text: 'hello', color: '#000000', background: '#ffffff' })
    expect(qr.generated).toMatchObject({ kind: 'qr', text: 'hello' })
    expect(qr.src.startsWith('data:image/svg+xml')).toBe(true)
  })

  it('a lucide icon draws as before', () => {
    const icon = createIconImage({
      name: 'star',
      markup: '<path d="M0 0"/>',
      color: '#ff0000',
      strokeWidth: 2,
    })
    expect(decode(icon.src)).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 24 24" fill="none" stroke="#ff0000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M0 0"/></svg>',
    )
  })

  it('a phosphor icon draws filled in its colour with its viewBox', () => {
    const icon = createIconImage({
      name: 'acorn',
      library: 'phosphor',
      weight: 'fill',
      viewBox: '0 0 256 256',
      markup: '<g fill="currentColor" stroke="none"><path d="M1 1"/></g>',
      color: '#123456',
      strokeWidth: 2,
    })
    const svg = decode(icon.src)
    expect(svg).toContain('viewBox="0 0 256 256"')
    expect(svg).toContain('<g fill="#123456" stroke="none"><path d="M1 1"/></g>')
    expect(svg).not.toContain('currentColor')
  })

  it('the duotone layer takes the accent colour or the icon colour at 0.2', () => {
    const markup =
      '<g fill="currentColor" stroke="none"><path data-accent="" d="M2 2"/><path d="M1 1"/></g>'
    const base = {
      name: 'acorn',
      library: 'phosphor' as const,
      weight: 'duotone' as const,
      viewBox: '0 0 256 256',
      markup,
      color: '#123456',
      strokeWidth: 2,
    }
    const plain = decode(createIconImage(base).src)
    expect(plain).toContain('<path d="M2 2" fill="#123456" opacity="0.2"/>')
    expect(plain).toContain('<path d="M1 1"/>')
    const accented = decode(createIconImage({ ...base, accent: '#ff8800' }).src)
    expect(accented).toContain('<path d="M2 2" fill="#ff8800"/>')
    expect(accented).not.toContain('opacity')
  })

  it("recolouring changes an icon's accent", () => {
    const doc = createDocument({ width: 100, height: 100 })
    doc.pages[0].elements.push(
      createIconImage({
        name: 'acorn',
        library: 'phosphor',
        weight: 'duotone',
        viewBox: '0 0 256 256',
        markup: '<g fill="currentColor" stroke="none"><path data-accent="" d="M2 2"/></g>',
        color: '#123456',
        accent: '#ff0000',
        strokeWidth: 2,
      }),
    )
    expect(designPalette(doc)).toContain('#ff0000')
    mapDocColors(doc, replaceColorFn('#ff0000', '#00ff00'))
    const el = doc.pages[0].elements[0] as ImageElement
    expect(el.generated).toMatchObject({ accent: '#00ff00', color: '#123456' })
    expect(decode(el.src)).toContain('fill="#00ff00"')
  })

  it('gladoffice keeps icon fields and drops malformed ones', () => {
    const doc = createDocument({ width: 100, height: 100 })
    const icon = createIconImage({
      name: 'acorn',
      library: 'phosphor',
      weight: 'duotone',
      viewBox: '0 0 256 256',
      markup: '<g fill="currentColor" stroke="none"><path data-accent="" d="M2 2"/></g>',
      color: '#123456',
      accent: '#ff0000',
      strokeWidth: 2,
    })
    doc.pages[0].elements.push(icon)
    expect(parseGladOfficeFile(serializeDoc(doc)).pages[0].elements[0]).toEqual(icon)

    const raw = JSON.parse(serializeDoc(doc))
    Object.assign(raw.pages[0].elements[0].generated, {
      library: 'feather',
      weight: 'heavy',
      accent: 'url(#x)',
      viewBox: '0 0 24 24" onload="x',
    })
    const g = (parseGladOfficeFile(JSON.stringify(raw)).pages[0].elements[0] as ImageElement)
      .generated as unknown as Record<string, unknown>
    expect(g.kind).toBe('icon')
    for (const key of ['library', 'weight', 'accent', 'viewBox']) expect(g[key]).toBeUndefined()
  })
})
