// SPDX-License-Identifier: Apache-2.0
// The XPS reader (docs/spec/viewers.md, Fixed-page documents › XPS).
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { encodePng } from '@gladoffice/platform/png'
import { formatOf } from '../src/paged'
import { deobfuscateFont, pageText, readXps } from '../src/xps/package'
import { openXpsDocument } from '../src/xps/document'
import { fixedPage, OXPS_NS, xps } from './fixtures'

async function drawn(bytes: Uint8Array, index = 0) {
  const doc = await openXpsDocument(bytes)
  const box = document.createElement('div')
  await doc.draw(index, box, 1)
  return { doc, svg: box.querySelector('svg')! }
}

describe('XPS', () => {
  it('refuses an XPS over the package entry limit', () => {
    const extra = Object.fromEntries(
      Array.from({ length: 10_000 }, (_, i) => [`piece${i}`, new Uint8Array()]),
    )
    expect(() => readXps(xps([fixedPage('')], { extra, store: true }))).toThrow()
  })

  it('the package lists its pages in order', () => {
    const pages = ['One', 'Two', 'Three'].map((word, i) =>
      fixedPage(
        `<Glyphs Fill="#ff000000" FontRenderingEmSize="12" OriginX="10" OriginY="20" UnicodeString="${word}"/>`,
        XPS_NS_OR(i),
        i === 2 ? 'Width="400" Height="300"' : undefined,
      ),
    )
    const pkg = readXps(xps(pages))
    expect(pkg.pages.map((p) => p.part)).toEqual([
      'Documents/1/Pages/1.fpage',
      'Documents/1/Pages/2.fpage',
      'Documents/1/Pages/3.fpage',
    ])
    expect(pkg.pages[2]).toMatchObject({ width: 400, height: 300 })
    expect([0, 1, 2].map((i) => pageText(pkg, i))).toEqual(['One', 'Two', 'Three'])
    // OpenXPS namespaces read the same
    const open = readXps(xps([fixedPage('', OXPS_NS)], { ns: OXPS_NS }))
    expect(open.pages).toHaveLength(1)
    expect(formatOf(xps([fixedPage('')]), 'file.bin')).toBe('xps')
  })

  it('interleaved parts are joined', () => {
    const body = Array.from(
      { length: 6 },
      (_, i) =>
        `<Glyphs Fill="#ff000000" FontRenderingEmSize="12" OriginX="10" OriginY="${20 + 20 * i}" UnicodeString="Line ${i + 1}"/>`,
    ).join('')
    const pkg = readXps(xps([fixedPage(body)], { interleave: true }))
    expect(pkg.pages).toHaveLength(1)
    expect(pageText(pkg, 0)).toBe(['1', '2', '3', '4', '5', '6'].map((n) => `Line ${n}`).join('\n'))
  })

  it('a path and its brush become SVG', async () => {
    const page = fixedPage(`
      <FixedPage.Resources><ResourceDictionary>
        <LinearGradientBrush x:Key="grad" MappingMode="Absolute" StartPoint="0,0" EndPoint="100,0">
          <LinearGradientBrush.GradientStops>
            <GradientStop Color="#FFFF0000" Offset="0"/><GradientStop Color="#800000FF" Offset="1"/>
          </LinearGradientBrush.GradientStops>
        </LinearGradientBrush>
      </ResourceDictionary></FixedPage.Resources>
      <Canvas RenderTransform="1,0,0,1,50,60" Opacity="0.5">
        <Path Data="F1 M 0,0 L 100,0 L 100,50 Z" Fill="#FF336699" Stroke="#FF000000" StrokeThickness="2"/>
        <Path Fill="{StaticResource grad}">
          <Path.Data><PathGeometry><PathFigure StartPoint="0,100" IsClosed="true">
            <PolyLineSegment Points="100,100 100,150"/>
          </PathFigure></PathGeometry></Path.Data>
        </Path>
      </Canvas>`)
    const { svg } = await drawn(xps([page]))
    expect(svg.getAttribute('viewBox')).toBe('0 0 816 1056')
    const group = svg.querySelector('g[transform]')!
    expect(group.getAttribute('transform')).toBe('matrix(1 0 0 1 50 60)')
    expect(group.getAttribute('opacity')).toBe('0.5')
    const [solid, filled] = Array.from(svg.querySelectorAll('path'))
    expect(solid!.getAttribute('d')).toBe('M 0,0 L 100,0 L 100,50 Z')
    expect(solid!.getAttribute('fill')).toBe('#336699')
    expect(solid!.getAttribute('fill-rule')).toBe('nonzero')
    expect(solid!.getAttribute('stroke')).toBe('#000000')
    expect(solid!.getAttribute('stroke-width')).toBe('2')
    expect(filled!.getAttribute('d')).toBe('M 0,100 L 100,100 L 100,150 Z')
    const ref = /^url\(#(.+)\)$/.exec(filled!.getAttribute('fill')!)![1]!
    const gradient = svg.querySelector(`linearGradient[id="${ref}"]`)!
    expect(gradient.getAttribute('x2')).toBe('100')
    const stops = gradient.querySelectorAll('stop')
    expect(stops[0]!.getAttribute('stop-color')).toBe('#ff0000')
    expect(Number(stops[1]!.getAttribute('stop-opacity'))).toBeCloseTo(128 / 255)
  })

  it("nested visual brushes stop at the page's budget", async () => {
    // each brush's visual holds three paths filled with the brush below: 3^7 brushes uncapped
    const square = (fill: string) => `<Path Data="M 0,0 L 10,0 L 10,10 Z" Fill="${fill}"/>`
    const brushes = Array.from(
      { length: 7 },
      (_, i) =>
        `<VisualBrush x:Key="b${i + 1}" Viewbox="0,0,10,10" ViewboxUnits="Absolute" Viewport="0,0,10,10" ViewportUnits="Absolute">
          <VisualBrush.Visual><Canvas>${square(`{StaticResource b${i}}`).repeat(3)}</Canvas></VisualBrush.Visual>
        </VisualBrush>`,
    ).join('')
    const page = fixedPage(`
      <FixedPage.Resources><ResourceDictionary>
        <SolidColorBrush x:Key="b0" Color="#FF336699"/>${brushes}
      </ResourceDictionary></FixedPage.Resources>
      ${square('{StaticResource b7}')}`)
    const { svg } = await drawn(xps([page]))
    expect(svg.querySelectorAll('pattern').length).toBeLessThanOrEqual(256)
    expect(svg.querySelector('rect[fill="#a0a0a0"]')).not.toBeNull()
  })

  it('glyphs are placed by origin, size and advances', async () => {
    const page = fixedPage(
      `<Glyphs Fill="#FF000000" FontUri="/Resources/font.ttf" FontRenderingEmSize="20" OriginX="100" OriginY="200" Indices=",50;,60;,40" UnicodeString="{}Abc" StyleSimulations="BoldSimulation"/>`,
    )
    const { svg } = await drawn(
      xps([page], { extra: { 'Resources/font.ttf': new Uint8Array(64) } }),
    )
    const text = svg.querySelector('text')!
    expect(text.textContent).toBe('Abc')
    // advances are in 1/100 em: 50 × 20 / 100 = 10, then 12
    expect(text.getAttribute('x')).toBe('100 110 122')
    expect(text.getAttribute('y')).toBe('200')
    expect(text.getAttribute('font-size')).toBe('20')
    expect(text.getAttribute('font-weight')).toBe('bold')
    expect(text.getAttribute('font-family')).toMatch(/^xps\d+-font-0$/)
  })

  it('an obfuscated font is restored from its GUID', async () => {
    const dir = join(__dirname, '../../fonts/hosted/anton')
    const font = readFileSync(
      join(
        dir,
        readdirSync(dir).find((f) => f.endsWith('.woff2'))!,
      ),
    )
    const guid = '0B1A2C3D-4E5F-6071-8293-A4B5C6D7E8F9'
    const hex = guid.replace(/-/g, '')
    // XPS font obfuscation: the first 32 bytes XORed with the GUID's bytes, last hex pair first
    const obfuscated = new Uint8Array(font)
    for (let i = 0; i < 32; i++)
      obfuscated[i]! ^= parseInt(hex.slice(30 - 2 * (i % 16), 32 - 2 * (i % 16)), 16)
    expect(obfuscated.subarray(0, 32)).not.toEqual(new Uint8Array(font).subarray(0, 32))
    const part = `Resources/{${guid}}.odttf`
    expect(deobfuscateFont(obfuscated, part)).toEqual(new Uint8Array(font))
    // a name without a GUID leaves the bytes alone
    expect(deobfuscateFont(obfuscated, 'Resources/font.odttf')).toEqual(obfuscated)
    const page = fixedPage(
      `<Glyphs Fill="#FF000000" FontUri="../../../${part}" FontRenderingEmSize="12" OriginX="0" OriginY="20" UnicodeString="x"/>`,
    )
    const { svg } = await drawn(xps([page], { extra: { [part]: obfuscated } }))
    expect(svg.querySelector('text')!.getAttribute('font-family')).toMatch(/-font-0$/)
  })

  it('a picture outside the package is never fetched', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no fetch'))
    const png = encodePng(2, 2, new Uint8ClampedArray(16).fill(255))
    const brush = (source: string) =>
      `<Path Data="M 0,0 L 96,0 96,96 0,96 Z"><Path.Fill><ImageBrush ImageSource="${source}" Viewbox="0,0,2,2" ViewboxUnits="Absolute" Viewport="0,0,96,96" ViewportUnits="Absolute"/></Path.Fill></Path>`
    const page = fixedPage(brush('https://example.com/x.png') + brush('/Resources/in.png'))
    const { svg } = await drawn(xps([page], { extra: { 'Resources/in.png': png } }))
    expect(fetch).not.toHaveBeenCalled()
    fetch.mockRestore()
    const hrefs = Array.from(svg.querySelectorAll('image')).map((i) => i.getAttribute('href')!)
    expect(hrefs).toHaveLength(1)
    expect(hrefs[0]).toMatch(/^(data:image\/png|blob:)/)
    expect(svg.outerHTML).not.toContain('example.com')
  })

  it('page markup never becomes live HTML', async () => {
    const page = fixedPage(`
      <Canvas FixedPage.NavigateUri="javascript:alert(1)" onload="alert(2)">
        <Path Data="M 0,0 L 10,10" Stroke="#FF000000" onclick="alert(3)"/>
      </Canvas>
      <script xmlns="http://www.w3.org/1999/xhtml">alert(4)</script>
      <Glyphs Fill="#FF000000" FontRenderingEmSize="12" OriginX="0" OriginY="20" UnicodeString="&lt;img src=x onerror=alert(5)&gt;" FixedPage.NavigateUri="https://example.org/"/>`)
    const { svg } = await drawn(xps([page]))
    expect(svg.querySelector('script, img, foreignObject')).toBeNull()
    for (const el of Array.from(svg.querySelectorAll('*')))
      for (const attr of Array.from(el.attributes)) expect(attr.name).not.toMatch(/^on/i)
    expect(svg.querySelector('text')!.textContent).toBe('<img src=x onerror=alert(5)>')
    const links = Array.from(svg.querySelectorAll('a'))
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['https://example.org/'])
    expect(links[0]!.getAttribute('target')).toBe('_blank')
    expect(links[0]!.getAttribute('rel')).toBe('noopener noreferrer')
  })
})

/** the second page in the OpenXPS namespace: one package may mix them */
function XPS_NS_OR(i: number) {
  return i === 1 ? OXPS_NS : undefined
}
