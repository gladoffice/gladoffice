// SPDX-License-Identifier: Apache-2.0
// What a plain Save writes back as it was opened (docs/spec/svg-editor.md, Imported size and
// Import safety): the root's own size and the address of a picture that is not loaded.
import { describe, expect, it } from 'vitest'
import { describeSvg } from '../agent/describe'
import { applySvgOpsWith } from '../agent/svg-ops'
import type { Project } from '../model/types'
import { SetArtboardCommand } from '../store/project-commands'
import { UngroupCommand } from '../store/structure-commands'
import { exportAnimatedSvg } from './animated-svg-export'
import { frameSvg } from './png-export'
import { exportStaticSvg } from './svg-export'
import { drawingFromMarkup, readSvgFile, serializeSvgFile } from './svg-file'
import { optimizedSvg } from './svg-optimize'
import { DEFAULT_OPTIMIZE_OPTIONS } from './svg-optimize-options'
import { withWebAddresses } from './svg-serialization'

const open = (root: string, content = '<rect width="10" height="10"/>') =>
  readSvgFile(`<svg xmlns="http://www.w3.org/2000/svg" ${root}>${content}</svg>`, 'a.svg')
/** the size attributes of the first tag, in the order they are written */
const size = (svg: string) =>
  [...svg.slice(0, svg.indexOf('>')).matchAll(/ ((?:width|height|viewBox)="[^"]*")/g)]
    .map((m) => m[1])
    .join(' ')
const saved = (project: Project) => size(serializeSvgFile(project))

it('adding a rectangle keeps imported text in the saved drawing', () => {
  const rich = [
    '<text y="40">10<tspan baseline-shift="super">3</tspan> CFU</text>',
    '<text y="40"><tspan text-decoration="line-through">€120</tspan> €80</text>',
    '<text>A<tspan dy="-2" font-size="8">B</tspan></text>',
    '<text>A<tspan font-size="8">B</tspan><tspan fill="red">C</tspan></text>',
    '<text><tspan class="big">A</tspan></text>',
    '<text><tspan style="font-style:italic">A</tspan></text>',
    '<text><tspan><tspan x="1 2" y="3 4">AB</tspan></tspan></text>',
    '<text><a href="#t">link</a></text>',
    '<text><textPath href="#curve">curve</textPath></text>',
  ]
  const { project } = open(
    'width="300" height="80"',
    '<path id="curve" d="M0 0L100 0"/>' +
      '<text x="20" y="40"><![CDATA[R&D < 5%]]></text>' +
      '<text id="t" xml:space="preserve"><title>Name</title><desc>Hint</desc> A<!--gap-->  &amp; <tspan>&#66;</tspan> </text>' +
      rich.join(''),
  )
  const edited = applySvgOpsWith(project, [{ op: 'addRect', x: 1, y: 1, width: 2, height: 2 }])
  if (!('project' in edited)) throw new Error(JSON.stringify(edited))
  const svg = serializeSvgFile(edited.project)
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
  expect(doc.querySelector('rect')).toBeTruthy()
  expect.soft(doc.querySelector('text')?.textContent).toBe('R&D < 5%')
  const label = doc.querySelector('text#t')!
  expect(label.getAttribute('xml:space')).toBe('preserve')
  expect(label.querySelector('title')?.textContent).toBe('Name')
  expect(label.querySelector('desc')?.textContent).toBe('Hint')
  expect(label.lastChild?.nodeValue).toBe(' A  & B ')
  for (const text of rich) expect(svg).toContain(text)
})

it('a text without a font keeps none until it gets one', () => {
  const { project } = open('viewBox="0 0 9 9"', '<text id="t">Hi</text>')
  // what the canvas, a PDF and the font picker have: a browser's own default
  expect(project.nodes.t).toMatchObject({ fontFamily: 'serif' })
  expect(exportStaticSvg(project)).not.toContain('font-family')
  expect(readSvgFile(serializeSvgFile(project), 'a.svg').project.nodes.t).toEqual(project.nodes.t)
  const edited = applySvgOpsWith(project, [{ op: 'update', id: 't', fontFamily: 'Inter' }])
  if (!('project' in edited)) throw new Error(JSON.stringify(edited))
  expect(exportStaticSvg(edited.project)).toContain('font-family="Inter"')
  const named = open('viewBox="0 0 9 9"', '<text font-family="serif">Hi</text>')
  expect(exportStaticSvg(named.project)).toContain('font-family="serif"')
  // a group's font goes from the group onto its text, or the root's would show
  const grouped = open(
    'viewBox="0 0 9 9" font-family="Arial"',
    '<g font-family="serif"><text>Hi</text></g>',
  )
  expect(exportStaticSvg(grouped.project)).toMatch(/<text[^>]* font-family="serif"/)
})

describe("a Save keeps the root's own size", () => {
  it.each([
    'width="100mm" height="50mm" viewBox="0 0 100 50"',
    'width="2.5in" viewBox="0 0 100 50"',
    'width="100%" height="100%" viewBox="0 0 100 50"',
    'width="10em" height="5em" viewBox="0 0 100 50"',
    'width="32" height="32" viewBox="0 0 100 50"',
    'viewBox="0 0 100 50"',
    'width="100%" height="100%"',
    'width="100" height="50" viewBox="0 0 100 50"',
  ])('%s', (root) => {
    const { project } = open(root)
    expect(saved(project)).toBe(root)
    // and again from the saved file, whose markup is its model's own
    const again = readSvgFile(serializeSvgFile(project), 'a.svg')
    expect(again.markupDiffers).toBe(false)
    expect(saved(again.project)).toBe(root)
    // and from its markup alone, as Code mode reads an edit
    expect(saved(again.importMarkup().project)).toBe(root)
  })

  it('a size without a viewBox gets one, and an origin that moved starts at 0', () => {
    expect(saved(open('width="1in" height="2in"').project)).toBe(
      'width="1in" height="2in" viewBox="0 0 96 192"',
    )
    expect(saved(open('width="1in" viewBox="5 5 100 50"').project)).toBe(
      'width="1in" viewBox="0 0 100 50"',
    )
    // a size that shows nothing is not kept
    expect(saved(open('width="0" height="0" viewBox="0 0 100 50"').project)).toBe(
      'viewBox="0 0 100 50"',
    )
  })

  it('without a viewBox, one side alone is written as the artboard', () => {
    // the other side would be the window's, or 150 px in a page
    for (const root of ['width="100"', 'height="2in"', 'width="50%"', '']) {
      const { project } = open(root)
      const { width, height } = project
      expect(saved(project)).toBe(
        `width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"`,
      )
    }
  })

  it("a resized artboard scales it, and undo brings the file's own size back", () => {
    const { project } = open('width="100mm" height="50mm" viewBox="0 0 100 50"')
    const resize = SetArtboardCommand({ width: 150 })
    const resized = resize.apply(project)
    expect(saved(resized)).toBe('width="150mm" height="50mm" viewBox="0 0 150 50"')
    const undone = resize.invert(project)
    expect(saved(undone)).toBe('width="100mm" height="50mm" viewBox="0 0 100 50"')
    expect(saved(SetArtboardCommand({ width: 100 }).apply(resized))).toBe(saved(undone))
    const wide = (root: string) =>
      saved(SetArtboardCommand({ width: 200 }).apply(open(root).project))
    expect(wide('width="100%" viewBox="0 0 100 50"')).toBe('width="100%" viewBox="0 0 200 50"')
    expect(wide('width="100%"')).toBe('width="200" height="600" viewBox="0 0 200 600"')
  })

  it("an exported SVG has it too; a drawn frame has the artboard's pixels", () => {
    const { project } = open('width="100mm" height="100mm" viewBox="0 0 100 50"')
    expect(size(exportStaticSvg(project))).toBe('width="100mm" height="100mm" viewBox="0 0 100 50"')
    expect(size(frameSvg(project, 0, null))).toBe('width="100" height="50" viewBox="0 0 100 50"')
  })

  it("a size typed in Code mode becomes the drawing's", () => {
    const { project } = open('width="100" height="50" viewBox="0 0 100 50"')
    const typed = serializeSvgFile(project).replace('width="100"', 'width="20cm"')
    expect(saved(drawingFromMarkup(typed, 'a').project)).toBe(
      'width="20cm" height="50" viewBox="0 0 100 50"',
    )
  })
})

describe("a Save keeps a web picture's address", () => {
  const web = 'https://x.example/a.png?b=1&amp;c=2'
  const loads = (svg: string) => / (?:xlink:)?href="[^"]*x\.example/.test(svg)
  const image = (address: string) =>
    `<image xmlns:xlink="http://www.w3.org/1999/xlink" ${address} width="5" height="5"/>`

  it.each([
    [`href="${web}"`, web],
    ['xlink:href="//x.example/a.png"', '//x.example/a.png'],
    ['href="file:///home/me/x.example/a.png"', 'file:///home/me/x.example/a.png'],
  ])('%s', (attribute, address) => {
    const { project, warnings } = open('viewBox="0 0 9 9"', image(attribute))
    // nothing was removed: the notice says why the frame is empty
    const notice = [{ key: 'io.svg.linkedPictures', vars: { count: 1 } }]
    expect(warnings).toEqual(notice)
    const file = serializeSvgFile(project)
    expect(file).toContain(` href="${address}"`)
    const again = readSvgFile(file, 'a.svg')
    expect(again.markupDiffers).toBe(false)
    expect(again.warnings).toEqual(notice)
    expect(serializeSvgFile(again.project)).toBe(file)
    expect(serializeSvgFile(again.importMarkup().project)).toContain(` href="${address}"`)
  })

  it('what the editor draws, previews and renders never has it as an address', async () => {
    const { project } = open('viewBox="0 0 9 9"', image(`href="${web}"`))
    const drawn = Object.values(project.nodes)[0]!
    expect(drawn).toMatchObject({ type: 'image', href: '' })
    for (const svg of [
      exportStaticSvg(project),
      exportAnimatedSvg(project, { loop: true }),
      frameSvg(project, 0, null),
      await optimizedSvg(project, DEFAULT_OPTIMIZE_OPTIONS),
    ])
      expect(loads(svg)).toBe(false)
    // the file an export writes has it
    const optimized = await optimizedSvg(project, DEFAULT_OPTIMIZE_OPTIONS)
    expect(loads(withWebAddresses(optimized))).toBe(true)
  })

  it.each([
    [
      'a pattern',
      (i: string) => `<defs><pattern id="p" width="9" height="9">${i}</pattern></defs>`,
    ],
    ['a symbol', (i: string) => `<symbol id="s">${i}</symbol><use href="#s"/>`],
    ['a switch', (i: string) => `<switch>${i}</switch>`],
    [
      'a filter',
      (i: string) => `<filter id="f">${i.replace('<image', '<feImage')}<feOffset/></filter>`,
    ],
  ])('%s keeps it too, and says the picture is not loaded', async (_, kept) => {
    for (const attribute of [`href="${web}"`, `xlink:href="${web}"`]) {
      const { project, warnings } = open('viewBox="0 0 9 9"', kept(image(attribute)))
      expect(warnings).toContainEqual({ key: 'io.svg.linkedPictures', vars: { count: 1 } })
      expect(warnings.map((w) => typeof w !== 'string' && w.key)).not.toContain(
        'io.svg.scriptStripped',
      )
      const drawn = exportStaticSvg(project)
      expect(loads(drawn)).toBe(false)
      const file = serializeSvgFile(project)
      expect(file).toContain(` href="${web}"`)
      const again = readSvgFile(file, 'a.svg')
      expect(again.markupDiffers).toBe(false)
      expect(again.warnings).toEqual([{ key: 'io.svg.linkedPictures', vars: { count: 1 } }])
      expect(loads(exportStaticSvg(again.project))).toBe(false)
      expect(serializeSvgFile(again.project)).toBe(file)
      expect(serializeSvgFile(again.importMarkup().project)).toContain(` href="${web}"`)
    }
  })

  it.each([
    ['a style', '<rect width="9" height="9" style="background:url(https://x.example/a.png)"/>'],
    ['a rule', '<style>.a{mask:url(https://x.example/m.svg#m)}</style><rect class="a"/>'],
    ['kept markup', '<switch><rect style="background:url(https://x.example/a.png)"/></switch>'],
    [
      'a picture in a label',
      '<foreignObject><img xmlns="http://www.w3.org/1999/xhtml" src="https://x.example/a.png"/></foreignObject>',
    ],
    ['another drawing', '<use href="https://x.example/a.svg#b"/>'],
  ])('%s that loads from outside says so, not that a script went', (_, content) => {
    const { warnings } = open('viewBox="0 0 9 9"', content)
    expect(warnings).toContainEqual({ key: 'io.svg.outsideStripped' })
    expect(warnings).not.toContainEqual({ key: 'io.svg.scriptStripped' })
  })

  it.each([
    'style="behavior:url(https://x.example/a.htc)"',
    'style="zoom:expression(alert(1))"',
    'onclick="alert(1)"',
  ])('%s that runs is still named as a script', (attribute) => {
    const { warnings } = open('viewBox="0 0 9 9"', `<rect ${attribute}/>`)
    expect(warnings).toEqual([{ key: 'io.svg.scriptStripped' }])
  })

  it('an optimized export has the address of a picture in a pattern', async () => {
    const { project } = open(
      'viewBox="0 0 9 9"',
      `<defs><pattern id="p" width="1" height="1">${image(`href="${web}"`)}</pattern></defs>` +
        '<rect width="9" height="9" fill="url(#p)"/>',
    )
    const optimized = await optimizedSvg(project, DEFAULT_OPTIMIZE_OPTIONS)
    expect(loads(optimized)).toBe(false)
    expect(loads(withWebAddresses(optimized))).toBe(true)
  })

  it('kept markup has no address under the inert name, which would be a second href', () => {
    const { project } = open(
      'viewBox="0 0 9 9"',
      '<defs><pattern id="p"><image href="#a" data-gladoffice-href="https://x.example/a.png"/></pattern></defs>' +
        '<use href="#p" data-gladoffice-href="https://x.example/b.png"/>',
    )
    const file = serializeSvgFile(project)
    expect(file).not.toContain('x.example')
    expect(readSvgFile(file, 'a.svg').markupDiffers).toBe(false)
  })

  it("an AI's outline of the drawing has the address", () => {
    const { project } = open('viewBox="0 0 9 9"', image('href="https://x.example/a.png"'))
    expect(describeSvg(project)).toContain('"href":"https://x.example/a.png"')
  })

  it('a picture put in its place takes over, and an address that runs is still removed', () => {
    const { project } = open('viewBox="0 0 9 9"', image(`href="${web}"`))
    const [id, node] = Object.entries(project.nodes)[0]!
    const png = 'data:image/png;base64,iVBORw0KGgo='
    const replaced = { ...project, nodes: { [id]: { ...node, href: png } as typeof node } }
    const artwork = exportStaticSvg(replaced)
    expect(artwork).toContain(png)
    expect(artwork).not.toContain('x.example')
    // and there is nothing left to say
    expect(readSvgFile(serializeSvgFile(replaced), 'a.svg').warnings).toEqual([])
    const unsafe = open('viewBox="0 0 9 9"', image('href="javascript:alert(1)//x.example"'))
    expect(unsafe.warnings).toEqual([{ key: 'io.svg.scriptStripped' }])
    expect(serializeSvgFile(unsafe.project)).not.toContain('x.example')
  })
})

describe('a Save leaves no reference without its definition', () => {
  const gradient =
    '<linearGradient id="g"><stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient>'
  const layer = '<rect width="9" height="9" fill="url(#g)"/>'

  it.each([
    ['a mask', `<defs>${gradient}<mask id="m">${layer}</mask></defs>${layer}<g mask="url(#m)"/>`],
    ['a pattern', `<defs>${gradient}<pattern id="p">${layer}</pattern></defs>${layer}`],
    [
      'a gradient made from it',
      `<defs>${gradient}<linearGradient id="h" href="#g" spreadMethod="reflect"/></defs>${layer}`,
    ],
    ['a switch', `<defs>${gradient}</defs>${layer}<switch>${layer}</switch>`],
    [
      'an animation',
      `<defs>${gradient}</defs>${layer}<rect width="9" height="9"><animate attributeName="fill" values="url(#g);red" dur="1s"/></rect>`,
    ],
    [
      'a kept rule',
      `<style>@media print { .a { fill: url(#g) } }</style><defs>${gradient}</defs>${layer}`,
    ],
  ])('a gradient used by a layer and by %s stays', (_, content) => {
    const file = serializeSvgFile(open('viewBox="0 0 9 9"', content).project)
    const artwork = file.replace(/<metadata>[\s\S]*?<\/metadata>/, '')
    expect(artwork).toContain('id="g"')
    expect(readSvgFile(file, 'a.svg').markupDiffers).toBe(false)
  })

  it.each([
    ['filter', '<filter id="d"><feGaussianBlur stdDeviation="2"/></filter>', 'filter="url(#d)"'],
    ['clip', '<clipPath id="d"><rect width="5" height="5"/></clipPath>', 'clip-path="url(#d)"'],
  ])('a %s used by a layer and by a kept rule stays', (_, definition, use) => {
    const property = use.split('=')[0]
    const rule = `<style>@media print { .a { ${property}: url(#d) } }</style>`
    const { project } = open('viewBox="0 0 9 9"', `${rule}${definition}<g ${use}>${layer}</g>`)
    expect(project.preserved?.defs).toContain('id="d"')
  })

  it("an arrow's own marker stays while kept markup names it too", () => {
    const line = '<path d="M0 0L9 9" stroke="red" marker-start="url(#k)" marker-end="url(#k)"/>'
    const { project } = open(
      'viewBox="0 0 9 9"',
      `<defs><marker id="k" data-gladoffice-marker="arrow"/></defs>${line}<switch>${line}</switch>`,
    )
    expect(project.preserved?.defs).toContain('id="k"')
  })

  it('a gradient only layers use is theirs, not kept beside them', () => {
    const { project } = open('viewBox="0 0 9 9"', `<defs>${gradient}</defs>${layer}`)
    expect(project.preserved?.defs).toBe('')
  })

  it('a layer moved out of the group that declared its namespace keeps it', () => {
    const { project } = open(
      'viewBox="0 0 9 9"',
      '<g xmlns:x="urn:x"><rect width="9" height="9" x:kind="a"/></g>',
    )
    const [group] = project.rootIds
    const file = serializeSvgFile(UngroupCommand([group!]).apply(project))
    expect(readSvgFile(file, 'a.svg').fromMetadata).toBe(true)
  })
})

describe('a stylesheet whose rules name a place in the drawing', () => {
  const chart = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><style>
.bars rect{fill:#4682b4}
.bars rect:hover{fill:orange}
@media print{.bars rect{fill:#000}}
.title{font:bold 24px Verdana,sans-serif}
.axis text{font-size:12px;fill:#555}
svg .k{stroke:#c00;stroke-width:4;fill:none}
</style><text id="title" class="title" x="20" y="40">Sales</text>
<g class="bars"><rect id="a" width="40" height="120"/><rect id="b" x="50" width="40" height="150"/></g>
<g class="axis"><text id="jan" x="45" y="260">Jan</text></g>
<path id="k" class="k" d="M240 100L300 200"/></svg>`
  const ink = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 148">
<style>.t{font:italic bold 9px Georgia,serif;letter-spacing:.5px}g>.z{fill:#008080}</style>
<g><circle id="b" cx="150" cy="40" r="10" class="z"/></g><text id="t" class="t" x="10" y="100">H</text></svg>`
  /** the saved text as another program reads it: its elements and its stylesheet */
  const written = (project: Project) => {
    const doc = new DOMParser().parseFromString(serializeSvgFile(project), 'image/svg+xml')
    return {
      css: doc.querySelector('style')?.textContent ?? '',
      at: (id: string) => doc.getElementById(id)!,
    }
  }

  it('is drawn on the canvas', () => {
    const { nodes } = readSvgFile(chart, 'css.svg').project
    expect(nodes.a!.fill).toMatchObject({ color: '#4682b4' })
    expect(nodes.jan).toMatchObject({ fontSize: 12, fill: { color: '#555555' } })
    expect(nodes.k!.stroke).toMatchObject({ width: 4, paint: { color: '#cc0000' } })
    expect(nodes.title).toMatchObject({
      fontSize: 24,
      fontWeight: 700,
      fontFamily: 'Verdana,sans-serif',
    })
    const { t } = readSvgFile(ink, 'ink.svg').project.nodes
    expect(t).toMatchObject({ fontSize: 9, fontWeight: 700, attrs: { 'font-style': 'italic' } })
  })

  it.each([
    ['css.svg', chart],
    ['ink.svg', ink],
  ])('an edit of %s shows in every program: no rule of the file outranks it', (name, svg) => {
    const { project } = readSvgFile(svg, name)
    const edited = applySvgOpsWith(project, [{ op: 'setStyle', ids: ['b'], fill: '#ff0000' }])
    if (!('project' in edited)) throw new Error('the edit was refused')
    const { css, at } = written(edited.project)
    expect(at('b').getAttribute('fill')).toBe('#ff0000')
    expect(css).not.toMatch(/4682b4|008080|font/)
  })

  it('a save without an edit keeps the look, and the states as rules', () => {
    const { css, at } = written(readSvgFile(chart, 'css.svg').project)
    expect(at('a').getAttribute('fill')).toBe('#4682b4')
    expect(at('k').getAttribute('stroke-width')).toBe('4')
    expect(css.trim()).toBe('.bars rect:hover{fill:orange}\n@media print{.bars rect{fill:#000}}')
  })
})
