// SPDX-License-Identifier: Apache-2.0
// SVG artwork in Design and Video (docs/spec/svg-editor.md, Artwork in Design and Video).
import { exportPptx } from '@gladoffice/pptx-artboard'
import { unzipSync, strFromU8 } from 'fflate'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { serveOwnOrigin } from '../../../fonts/tests/helpers'
import type { GroupElement, ImageElement } from '../types'
import { createDocument, createImage } from '../utils/factory'
import {
  artworkFonts,
  artworkStill,
  artworkText,
  isLottie,
  isSvgFile,
  stillPage,
  svgArtworkOf,
  withArtworkStills,
} from './artwork'
import { svgDataUrl } from './artwork'

const STILL =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>'
const CSS =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><style>@keyframes spin{to{transform:rotate(1turn)}} rect{animation:spin 1s infinite}</style><rect width="10" height="10"/></svg>'
const SMIL =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"><animate attributeName="x" from="0" to="5" dur="1s"/><animateTransform attributeName="transform" type="rotate" dur="2s"></animateTransform></rect><set attributeName="fill" to="red"/></svg>'
const EDITOR = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:g="https://gladoffice.com/ns/svg/1" viewBox="0 0 10 10"><metadata><g:project>{}</g:project></metadata><style>@keyframes a{to{opacity:0}} rect{animation:a 1s infinite}</style><rect width="10" height="10"/></svg>`

const text = (src: string) => {
  const m = /^data:image\/svg\+xml(;base64)?,(.*)$/s.exec(src)!
  return m[1]
    ? new TextDecoder().decode(Uint8Array.from(atob(m[2]!), (c) => c.charCodeAt(0)))
    : decodeURIComponent(m[2]!)
}

afterEach(() => {
  vi.unstubAllGlobals()
})

// WOFF2 files are read from the working tree; slow when the suite runs in parallel
describe('SVG artwork', { timeout: 30_000 }, () => {
  it('svgArtworkOf tells a still, an animated and an SVG editor file apart', () => {
    expect(svgArtworkOf('data:image/png;base64,iVBORw0KGgo=')).toBeNull()
    expect(svgArtworkOf('https://example.org/a.svg')).toBeNull()
    expect(svgArtworkOf(svgDataUrl(STILL))).toEqual({ animated: false, sampled: false })
    expect(svgArtworkOf(svgDataUrl(CSS))).toEqual({ animated: true, sampled: false })
    // percent-encoded, as other apps write it
    expect(svgArtworkOf(`data:image/svg+xml,${encodeURIComponent(SMIL)}`)).toEqual({
      animated: true,
      sampled: false,
    })
    expect(svgArtworkOf(svgDataUrl(EDITOR))).toEqual({ animated: true, sampled: true })
    // a word that only starts like a SMIL element is not one
    expect(svgArtworkOf(svgDataUrl(STILL.replace('<rect', '<settings/><rect')))?.animated).toBe(
      false,
    )
  })

  it('artworkStill takes CSS and SMIL animation out of an svg picture', () => {
    const still = svgDataUrl(STILL)
    expect(artworkStill(still)).toBe(still)
    expect(artworkStill('data:image/png;base64,iVBORw0KGgo=')).toBe(
      'data:image/png;base64,iVBORw0KGgo=',
    )

    const css = text(artworkStill(svgDataUrl(CSS)))
    expect(css).toMatch(/<style>\*\{animation:none!important\}<\/style><\/svg>$/)
    expect(css).toContain('<rect width="10" height="10"/>')

    const smil = text(artworkStill(`data:image/svg+xml,${encodeURIComponent(SMIL)}`))
    expect(smil).not.toMatch(/<animate|<set/)
    expect(smil).toContain('<rect width="10" height="10"></rect>')
    expect(svgArtworkOf(svgDataUrl(smil))?.animated).toBe(false)

    // a page's pictures, in groups too, go still; a page without any stays the same object
    const animated = createImage({ src: svgDataUrl(CSS) })
    const group = {
      ...createImage(),
      type: 'group',
      children: [animated],
    } as unknown as GroupElement
    const page = {
      id: 'p',
      background: { type: 'solid', color: '#fff' },
      elements: [group],
    } as never
    const out = stillPage(page)
    const inner = ((out as { elements: GroupElement[] }).elements[0]!.children[0] as ImageElement)
      .src
    expect(text(inner)).toContain('animation:none')
    const plain = {
      ...(page as object),
      elements: [createImage({ src: svgDataUrl(STILL) })],
    } as never
    expect(stillPage(plain)).toBe(plain)
  })

  it('an animated svg picture goes to PowerPoint as its still PNG only', async () => {
    const PNG =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
    const doc = createDocument({ width: 960, height: 540 })
    doc.pages[0]!.elements = [
      createImage({ id: 'moving', src: svgDataUrl(CSS) }),
      createImage({ id: 'still', src: svgDataUrl(STILL) }),
    ]
    const drawn: string[] = []
    const ready = await withArtworkStills(doc, async (src) => {
      drawn.push(src)
      return PNG
    })
    // the document itself is not changed
    expect((doc.pages[0]!.elements[0] as ImageElement).src).toBe(svgDataUrl(CSS))
    expect(drawn).toHaveLength(1)
    expect(text(drawn[0]!)).toContain('animation:none')
    const [moving, still] = ready.pages[0]!.elements as ImageElement[]
    expect(moving!.src).toBe(PNG)
    expect(still!.src).toBe(svgDataUrl(STILL))

    const png = Uint8Array.from(atob(PNG.split(',')[1]!), (c) => c.charCodeAt(0))
    const { bytes } = await exportPptx(ready, {
      loadImage: async () => ({ bytes: png, ext: 'png' }),
    })
    const files = unzipSync(bytes)
    const svgs = Object.keys(files).filter((name) => name.endsWith('.svg'))
    // only the still SVG goes beside its PNG
    expect(svgs).toHaveLength(1)
    expect(strFromU8(files[svgs[0]!]!)).toBe(STILL)

    // where the PNG cannot be drawn, the still SVG goes instead
    const fallback = await withArtworkStills(doc, async () => null)
    expect(text((fallback.pages[0]!.elements[0] as ImageElement).src)).toContain('animation:none')
    // a document without animated pictures is the same object
    const plain = createDocument({ width: 10, height: 10 })
    expect(await withArtworkStills(plain, async () => PNG)).toBe(plain)
  })

  it("artworkFonts embeds the fonts an svg picture's text names", async () => {
    const requested = serveOwnOrigin()
    // families inherited from a group, a weight as a word, a tspan's own inline style
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 20"><g font-family="Inter, sans-serif" font-weight="bold"><text x="0" y="10">Hi &amp; <tspan style="font-family: \'Lora\'; font-style: italic">there</tspan></text></g><text font-family="serif">generic</text></svg>'
    const src = svgDataUrl(svg)
    const out = text(await artworkFonts(src))
    const style = /<defs><style>([\s\S]*?)<\/style><\/defs>/.exec(out)?.[1] ?? ''
    expect(
      out.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 20"><defs><style>'),
    ).toBe(true)
    expect(artworkText(svg)).toEqual([
      { family: 'Inter', weight: 700, italic: false, text: 'Hi & ' },
      { family: 'Lora', weight: 700, italic: true, text: 'there' },
      { family: 'serif', weight: 400, italic: false, text: 'generic' },
    ])
    expect(style).toMatch(/@font-face\{font-family:"Inter";[^}]*data:font\/woff2;base64,/)
    expect(style).toMatch(/@font-face\{font-family:"Lora";[^}]*data:font\/woff2;base64,/)
    // only the GladOffice fonts named; a generic family carries nothing
    expect(new Set([...style.matchAll(/font-family:"([^"]+)"/g)].map((m) => m[1]))).toEqual(
      new Set(['Inter', 'Lora']),
    )
    expect(out).toContain('Hi &amp; <tspan')
    expect(requested.length).toBeGreaterThan(0)
    // kept per src: a second picture of the same file fetches nothing
    const count = requested.length
    expect(await artworkFonts(src)).toBe(await artworkFonts(src))
    expect(requested).toHaveLength(count)

    // an existing <defs> takes the rules
    const withDefs = text(
      await artworkFonts(
        svgDataUrl(
          '<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g"/></defs><text font-family="Inter">A</text></svg>',
        ),
      ),
    )
    expect(withDefs).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"><defs><style>@font-face/)
    expect(withDefs.match(/<defs>/g)).toHaveLength(1)
  })

  it('an svg picture without text loads no font code', async () => {
    const requested = serveOwnOrigin()
    const still = svgDataUrl(STILL)
    expect(await artworkFonts(still)).toBe(still)
    const png = 'data:image/png;base64,iVBORw0KGgo='
    expect(await artworkFonts(png)).toBe(png)
    // text in a generic family only, or fonts the file already carries
    const generic = svgDataUrl(
      '<svg xmlns="http://www.w3.org/2000/svg"><text font-family="sans-serif">A</text></svg>',
    )
    expect(await artworkFonts(generic)).toBe(generic)
    const carried = svgDataUrl(
      '<svg xmlns="http://www.w3.org/2000/svg"><defs><style>@font-face{font-family:"Inter";src:url(data:font/woff2;base64,AA==)}</style></defs><text font-family="Inter">A</text></svg>',
    )
    expect(await artworkFonts(carried)).toBe(carried)
    expect(requested).toEqual([])
  })

  it('tells an SVG file and a Lottie animation', () => {
    expect(isSvgFile({ type: 'image/svg+xml', name: 'a' })).toBe(true)
    expect(isSvgFile({ type: '', name: 'Logo.SVG' })).toBe(true)
    expect(isSvgFile({ type: 'image/png', name: 'a.svg' })).toBe(false)
    expect(isLottie({ fr: 30, ip: 0, op: 60, w: 100, h: 100, layers: [] })).toBe(true)
    expect(isLottie({ fr: '30', ip: 0, op: 60, w: 100, h: 100, layers: [] })).toBe(false)
    expect(isLottie({ name: 'package', version: '1.0.0' })).toBe(false)
    expect(isLottie(null)).toBe(false)
  })
})
