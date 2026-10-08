// SPDX-License-Identifier: Apache-2.0
// From artboard (MIT, same author as GladOffice); see NOTICE.
import { describe, expect, it } from 'vitest'
import { createIconImage, createQrImage, qrSrc } from './generated'
import { mapDocColors, replaceColorFn } from './recolor'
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
})
