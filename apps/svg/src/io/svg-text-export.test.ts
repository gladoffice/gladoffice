// SPDX-License-Identifier: Apache-2.0
import { readFile, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { HOSTED, inRange } from '@gladoffice/fonts'
import { fontFileUrl } from '@gladoffice/fonts/urls'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBlankProject, createGroup, createText } from '../model/factories'
import type { Project, TextNode } from '../model/types'
import { exportAnimatedSvg } from './animated-svg-export'
import { exportStaticSvg } from './svg-export'
import { prepareSvgText, readTextMode, saveTextMode, TEXT_MODE_KEY } from './svg-text-export'

/**
 * The GladOffice font files from the package's own hosted/ folder (a file: URL in Vitest)
 * and the subsetter's wasm (a /@fs/ path).
 */
async function fileFetch(input: RequestInfo | URL): Promise<Response> {
  const url = String(input)
  const fs = /\/@fs(\/[^?]+)/.exec(url)?.[1]
  if (!url.startsWith('file:') && !fs) return new Response(null, { status: 404 })
  try {
    const bytes = await readFile(fs ?? fileURLToPath(url))
    return new Response(bytes, { status: 200 })
  } catch {
    return new Response(null, { status: 404 })
  }
}

function textProject(...texts: Partial<TextNode>[]): Project {
  const project = createBlankProject()
  const nodes = texts.map((partial) => createText({ transform: { x: 40, y: 80 }, ...partial }))
  return {
    ...project,
    nodes: { ...project.nodes, ...Object.fromEntries(nodes.map((node) => [node.id, node])) },
    rootIds: [...project.rootIds, ...nodes.map((node) => node.id)],
  }
}

/** The unicode-range of each embedded rule ('' for a whole face). */
const ruleRanges = (css: string) =>
  [...css.matchAll(/@font-face\{[^}]*\}/g)].map(
    ([rule]) => /unicode-range:([^;]+);/.exec(rule)?.[1] ?? '',
  )

const INTER = 'Inter'

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(fileFetch))
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('text in exported SVGs', () => {
  it('embedded fonts carry only the font slices the text needs', async () => {
    const project = textProject({ text: 'Hello', fontFamily: `${INTER}, sans-serif` })
    const text = await prepareSvgText(project, 'embed')
    expect(text.missing).toEqual([])
    const ranges = ruleRanges(text.fontCss ?? '')
    // the Latin slice of the upright face only: not Cyrillic, Greek, Vietnamese, Latin Extended
    expect(ranges).toHaveLength(1)
    for (const range of ranges)
      expect([...'Hello'].some((c) => inRange(range)(c.codePointAt(0)!))).toBe(true)
    // smaller than the family's files together
    const dir = fileURLToPath(fontFileUrl(HOSTED[INTER]!.slug, ''))
    const faces = JSON.parse(await readFile(`${dir}/faces.json`, 'utf8')) as {
      faces: { file: string }[]
    }
    let whole = 0
    for (const face of faces.faces) whole += (await stat(`${dir}/${face.file}`)).size
    expect(new Blob([text.fontCss ?? '']).size).toBeLessThan(whole)
    const svg = exportStaticSvg(project, undefined, { text })
    expect(svg).toContain('<style>@font-face{font-family:"Inter"')
    expect(svg).toContain('src:url("data:font/woff2;base64,')
    expect(svg).toContain('<text')
  })

  it('each font scope carries its characters', async () => {
    const project = textProject(
      { text: 'GladOffice', fontFamily: 'Outfit' },
      { text: '你好，世界', fontFamily: 'Noto Sans SC' },
    )
    const [font, slices, glyphs] = await Promise.all(
      (['font', 'slices', 'characters'] as const).map((scope) =>
        prepareSvgText(project, 'embed', [], scope),
      ),
    )
    for (const text of [font, slices, glyphs]) expect(text.missing).toEqual([])
    const css = (text: typeof font) => text.fontCss ?? ''
    // Used slices: WOFF2 slices; Whole font: every slice; Used characters: TrueType cuts
    expect(css(slices)).toContain('data:font/woff2;base64,')
    expect(ruleRanges(css(font)).length).toBeGreaterThan(ruleRanges(css(slices)).length)
    expect(ruleRanges(css(glyphs))).toEqual(ruleRanges(css(slices)))
    expect(css(glyphs)).toContain('data:font/ttf;base64,')
    expect(css(glyphs)).not.toContain('data:font/woff2;base64,')
    expect(css(font).length).toBeGreaterThan(css(slices).length)
    expect(css(slices).length).toBeGreaterThan(css(glyphs).length)
  }, 60_000)

  it('every character of the text is in an embedded face', async () => {
    const words = 'Hello Привет'
    const project = textProject({ text: words, fontFamily: INTER })
    const text = await prepareSvgText(project, 'embed')
    const ranges = ruleRanges(text.fontCss ?? '')
    expect(ranges.length).toBeGreaterThanOrEqual(2)
    for (const char of words.replaceAll(' ', ''))
      expect(ranges.some((range) => inRange(range)(char.codePointAt(0)!))).toBe(true)
  })

  it('outlines leave no text element', async () => {
    const project = textProject(
      { text: 'Hi', fontFamily: INTER, textAnchor: 'start' },
      { text: 'Hi', fontFamily: INTER, textAnchor: 'middle', fontWeight: 700 },
    )
    const text = await prepareSvgText(project, 'outline')
    expect(text.missing).toEqual([])
    expect(text.outlines?.size).toBe(2)
    const [start, middle] = [...text.outlines!.values()]
    expect(start).toMatch(/^M/)
    // centred: the glyphs sit around the origin
    expect(Number(/^M(-?[\d.]+)/.exec(middle!)![1])).toBeLessThan(0)
    for (const svg of [
      exportStaticSvg(project, undefined, { text }),
      exportAnimatedSvg(project, { loop: true, text }),
    ]) {
      expect(svg).not.toContain('<text')
      expect(svg).toContain(`<path transform="translate(40 80)"`)
    }
  })

  it('outlines apply letter-spacing and keep other units as text', async () => {
    const xs = (d: string) => [...d.matchAll(/(-?[\d.]+) -?[\d.]+/g)].map((m) => Number(m[1]))
    const right = (d: string) => Math.max(...xs(d))
    const left = (d: string) => Math.min(...xs(d))
    const spaced = (spacing?: string, textAnchor: TextNode['textAnchor'] = 'start') =>
      createText({
        text: 'Hi',
        fontFamily: INTER,
        fontSize: 20,
        textAnchor,
        ...(spacing ? { attrs: { 'letter-spacing': spacing } } : {}),
      })
    const nodes = [
      spaced(),
      spaced('10'),
      spaced('0.5em'),
      spaced('10px', 'end'),
      spaced(undefined, 'end'),
      spaced('5%'),
    ]
    const project = textProject()
    const drawing: Project = {
      ...project,
      nodes: { ...project.nodes, ...Object.fromEntries(nodes.map((node) => [node.id, node])) },
      rootIds: [...project.rootIds, ...nodes.map((node) => node.id)],
    }
    const { outlines, missing } = await prepareSvgText(drawing, 'outline')
    expect(missing).toEqual([])
    const [plain, px, em, endSpaced, end] = nodes.map((node) => outlines!.get(node.id))
    // one gap between H and i: the i moves right by the spacing, the H stays
    expect(left(px!)).toBeCloseTo(left(plain!), 2)
    expect(right(px!) - right(plain!)).toBeCloseTo(10, 1)
    // 0.5em of a 20 px font is 10 px
    expect(em).toBe(px)
    // Right ends after the trailing space too: everything moves left by two spacings
    expect(left(end!) - left(endSpaced!)).toBeCloseTo(20, 1)
    // a unit the outline cannot place stays text
    expect(outlines!.has(nodes[5]!.id)).toBe(false)

    // a group's letter-spacing reaches the text inside it
    const inner = spaced()
    const group = createGroup({ children: [inner.id], attrs: { 'letter-spacing': '10' } })
    const grouped: Project = {
      ...project,
      nodes: { ...project.nodes, [group.id]: group, [inner.id]: inner },
      rootIds: [...project.rootIds, group.id],
    }
    const nested = await prepareSvgText(grouped, 'outline')
    expect(nested.outlines!.get(inner.id)).toBe(px)
  }, 60_000)

  it('font names only equals the plain export', async () => {
    const project = textProject({ text: 'Hello', fontFamily: INTER })
    const text = await prepareSvgText(project, 'names')
    expect(text).toEqual({ missing: [] })
    expect(exportStaticSvg(project, undefined, { text })).toBe(exportStaticSvg(project))
    expect(exportAnimatedSvg(project, { loop: true, text })).toBe(
      exportAnimatedSvg(project, { loop: true }),
    )
    expect(vi.mocked(fetch)).not.toHaveBeenCalled()
  })

  it('a family the export cannot carry stays a name and is reported', async () => {
    const project = textProject(
      { text: 'Device', fontFamily: '"No Such Device Font", serif' },
      { text: 'Hosted', fontFamily: INTER },
    )
    const embedded = await prepareSvgText(project, 'embed')
    expect(embedded.missing).toEqual(['No Such Device Font'])
    const outlined = await prepareSvgText(project, 'outline')
    expect(outlined.missing).toEqual(['No Such Device Font'])
    expect(outlined.outlines?.size).toBe(1)
    const svg = exportStaticSvg(project, undefined, { text: outlined })
    expect(svg.match(/<text/g)).toHaveLength(1)
    expect(svg).toContain('No Such Device Font')
  })

  it('a family the Embed fonts list leaves unchecked stays a name', async () => {
    const project = textProject(
      { text: 'Hosted', fontFamily: INTER },
      { text: 'Serif', fontFamily: 'Lora' },
    )
    const embedded = await prepareSvgText(project, 'embed', ['Lora'])
    expect(embedded.missing).toEqual(['Lora'])
    expect(embedded.fontCss).toContain('font-family:"Inter"')
    expect(embedded.fontCss).not.toContain('"Lora"')
    // outlines carry every family, whatever the list says
    const outlined = await prepareSvgText(project, 'outline', ['Lora'])
    expect(outlined.missing).toEqual([])
  })

  it('the choice is remembered per browser', () => {
    localStorage.removeItem(TEXT_MODE_KEY)
    expect(readTextMode()).toBe('embed')
    saveTextMode('outline')
    expect(readTextMode()).toBe('outline')
    localStorage.setItem(TEXT_MODE_KEY, 'bogus')
    expect(readTextMode()).toBe('embed')
    localStorage.removeItem(TEXT_MODE_KEY)
  })
})
