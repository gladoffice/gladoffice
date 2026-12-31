// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Light and dark in the web export (docs/spec/editors.md, Light and dark colours).
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ArtboardDocument, ColorScheme, DocKind, ShapeElement, TextElement } from '../../types'
import { createDocument, createShape, createText } from '../../utils/factory'
import { exportHtmlFiles } from './bundle'
import { SCHEME_KEY, SchemeVars, schemeExport, schemeMarkup, schemeShaders } from './scheme'
import { buildTimeline, pageContext } from '../../animation/timeline'
import { hexRgb, presetColors } from '../../animation/shader-presets'
import { pageInScheme, roleOfColour, schemePairs, useScheme } from '../../utils/scheme'
import { contrastRatio } from '../../utils/color'
import { textureFill } from '../../textures/procedural'

const scheme: ColorScheme = {
  light: {
    ground: '#ffffff',
    text: '#111111',
    primary: '#2255cc',
    surface: '#f2f2f2',
    muted: '#555555',
    accent: '#cc2255',
    accent2: '#cc5522',
    line: '#dddddd',
  },
  dark: {
    ground: '#101418',
    text: '#eeeeee',
    primary: '#88aaff',
    surface: '#1c2128',
    muted: '#aaaaaa',
    accent: '#ffcc66',
    accent2: '#ff9966',
    line: '#333a44',
  },
}

function site(kind: DocKind = 'site'): ArtboardDocument {
  const doc = createDocument({ width: 800, height: 600, name: 'Site' })
  doc.kind = kind
  doc.pages[0]!.background = '#ffffff'
  doc.pages[0]!.elements = [
    createShape({
      id: 'card',
      fill: '#f2f2f2',
      stroke: '#dddddd',
      strokeWidth: 1,
      x: 0,
      y: 0,
      width: 200,
      height: 100,
    } as Partial<ShapeElement>),
    createShape({ id: 'half', fill: '#2255cc80', x: 300, y: 0, width: 100, height: 100 }),
    createShape({ id: 'odd', fill: '#7a3e9d', x: 0, y: 300, width: 400, height: 200 }),
    createText({
      id: 'body',
      text: 'Hello',
      color: '#111111',
      x: 500,
      y: 300,
      width: 200,
      height: 40,
    }),
    createText({
      id: 'on-odd',
      text: 'Kept',
      color: '#ffffff',
      x: 50,
      y: 350,
      width: 200,
      height: 40,
    }),
  ]
  return doc
}

/** the colours of the document's first page that differ in the other set, as variables */
const vars = (doc: ArtboardDocument) =>
  new SchemeVars(scheme, schemePairs(doc.pages[0]!, pageInScheme(doc.pages[0]!, scheme, 'dark')))

const page = async (doc: ArtboardDocument, kind: DocKind = 'site') => {
  const files = await exportHtmlFiles(doc, kind, { scheme })
  return files.get(kind === 'app' ? 'screen-1-page-1.html' : 'index.html') as string | undefined
}

afterEach(() => {
  document.documentElement.removeAttribute('data-theme')
  vi.unstubAllGlobals()
})

describe('web export in light and dark', () => {
  it('a website export writes role colours as variables with both sets', async () => {
    const html = (await page(site()))!
    expect(html).toContain(':root{--gc-ground:#ffffff;--gc-text:#111111')
    expect(html).toContain('--gc-ground:#101418')
    expect(html).toContain('var(--gc-text)')
    expect(html).toContain('body{background:var(--gc-ground)}')
    expect(html).toContain('color-mix(in srgb, var(--gc-primary) 50.2%, transparent)')
    expect(html).toContain('data-scheme-toggle')
    expect(html).toContain('aria-label="Switch between light and dark"')
  })

  it('the dark set applies by prefers-color-scheme and by data-theme, and a light choice wins over a dark system', () => {
    const { css } = schemeExport(scheme, 'Switch')
    expect(css).toMatch(
      /@media \(prefers-color-scheme:dark\)\{:root:not\(\[data-theme="light"\]\)\{--gc-ground:#101418;/,
    )
    expect(css).toContain(':root[data-theme="dark"]{--gc-ground:#101418;')
    expect(css).toContain(':root[data-theme="light"]{color-scheme:light}')
  })

  it("a phone's copies of a text keep that text's colours in both schemes", async () => {
    const doc = site()
    const flow = {
      direction: 'column',
      gap: 0,
      padding: { t: 0, r: 0, b: 0, l: 0 },
      align: 'start',
      justify: 'start',
    } as const
    const box = (id: string, fill: string, children: TextElement[]) =>
      ({
        id,
        type: 'group',
        x: 0,
        y: 0,
        width: 800,
        height: 200,
        rotation: 0,
        opacity: 1,
        autoLayout: flow,
        children: [
          {
            ...createShape({ id: `${id}-ground`, fill, x: 0, y: 0, width: 800, height: 200 }),
            layout: { absolute: true, constraints: { h: 'left-right', v: 'top-bottom' } },
          },
          ...children,
        ],
      }) as unknown as ArtboardDocument['pages'][0]['elements'][0]
    const qa = createText({
      id: 'q',
      text: 'Open?',
      role: 'heading',
      color: '#ffffff',
      x: 0,
      y: 0,
      width: 400,
      height: 40,
    })
    const answer = createText({
      id: 'a',
      text: 'Daily.',
      color: '#ffffff',
      x: 0,
      y: 60,
      width: 400,
      height: 40,
    })
    const cta = createText({
      id: 'cta',
      text: 'Book',
      color: '#ffffff',
      x: 0,
      y: 0,
      width: 400,
      height: 40,
      link: { url: 'https://example.org' },
    })
    doc.pages[0]!.autoLayout = flow
    doc.pages[0]!.elements = [
      {
        ...box('faq', '#7a3e9d', [qa, answer]),
        responsive: { phone: { accordion: true } },
      } as never,
      { ...box('act', '#7a3e9d', [cta]), y: 200 } as never,
    ]
    doc.pages[0]!.responsive = { phone: { ctaBar: 'act' } }
    const html = (await page(doc))!
    const tpl = document.createElement('template')
    tpl.innerHTML = html.slice(html.indexOf('<body>') + 6, html.lastIndexOf('</body>'))
    const colour = (el: Element | null | undefined) =>
      /[^-]color:\s*([^;"]+)/.exec(el?.outerHTML ?? '')?.[1]
    const at = (id: string) => colour(tpl.content.querySelector(`[data-el-id="${id}"]`))
    expect(at('q')).not.toContain('var(')
    expect(colour(tpl.content.querySelector('.al-acc summary > *'))).toBe(at('q'))
    expect(tpl.content.querySelector<HTMLElement>('.al-acc summary')!.style.color).toBe(at('q'))
    expect(colour(tpl.content.querySelector('.al-cta-bar [data-el-type="text"]'))).toBe(at('cta'))
  })

  it("a call to action with no button takes the ink of the phone's bar in both schemes", async () => {
    const doc = site()
    const flow = {
      direction: 'column',
      gap: 0,
      padding: { t: 0, r: 0, b: 0, l: 0 },
      align: 'start',
      justify: 'start',
    } as const
    const text = (id: string, y: number, more: Partial<TextElement> = {}) =>
      createText({ id, text: id, color: '#ffffff', x: 0, y, width: 400, height: 40, ...more })
    doc.pages[0]!.autoLayout = flow
    doc.pages[0]!.elements = [
      {
        id: 'hero',
        type: 'group',
        x: 0,
        y: 0,
        width: 800,
        height: 400,
        rotation: 0,
        opacity: 1,
        autoLayout: flow,
        children: [
          {
            ...createShape({ id: 'panel', fill: '#1b2a4a', x: 0, y: 0, width: 800, height: 400 }),
            layout: { absolute: true, constraints: { h: 'left-right', v: 'top-bottom' } },
          },
          text('title', 0),
          text('go', 60, { link: { url: 'https://example.org' } }),
        ],
      } as never,
    ]
    doc.pages[0]!.responsive = { phone: { ctaBar: 'go' } }
    const html = (await page(doc))!
    const tpl = document.createElement('template')
    tpl.innerHTML = html.slice(html.indexOf('<body>') + 6, html.lastIndexOf('</body>'))
    const label = tpl.content.querySelector<HTMLElement>('.al-cta-bar > .al-cta-label')!
    expect(label.style.getPropertyValue('--menu-fg-l')).toBe(scheme.light.text)
    expect(label.style.getPropertyValue('--menu-fg-d')).toBe(scheme.dark.text)
    expect(html).toContain('.al-cta-label,.al-cta-label *{color:var(--menu-fg)!important')
    // the menu's own rule hides the menu only: a label that is no link has no other display
    expect(html).not.toMatch(/\.al-cta-label\{display:none/)
    // on its own panel it keeps its white
    expect(tpl.content.querySelector('[data-el-id="go"]')!.outerHTML).toMatch(
      /color:\s*(#ffffff|rgb\(255, 255, 255\))/,
    )
  })

  it('SVG paint attributes become styles that use the variables', () => {
    const roles = roleOfColour(scheme)
    const out = schemeMarkup(
      '<svg><path fill="#2255CC" stroke="#7a3e9d"></path><rect fill="url(#ffffff)" style="fill:#f2f2f2" stroke="#dddddd"></rect><stop stop-color="rgb(255, 255, 255)"></stop></svg><p style="color:#111111;background:#111111"></p>',
      roles,
    )
    expect(out).toContain('<path stroke="#7a3e9d" style="fill:var(--gc-primary)">')
    expect(out).toContain('fill="url(#ffffff)"')
    expect(out).toContain('style="fill:var(--gc-surface);stroke:var(--gc-line)"')
    expect(out).toContain('style="stop-color:var(--gc-ground)"')
    // the text colour is an ink's role, never a fill's
    expect(out).toContain('style="color:var(--gc-text);background:#111111"')
  })

  it('colours not tied to a role follow the lightness curve as variables', async () => {
    const doc = site()
    doc.pages[0]!.elements.push(
      createText({
        id: 'grey',
        text: 'Hours',
        color: '#bbbbbb',
        x: 500,
        y: 400,
        width: 200,
        height: 40,
      }),
    )
    const html = (await page(doc))!
    // a vivid colour of its own stays, and so does what lies on it
    expect(html).toMatch(/#7a3e9d|rgb\(122, 62, 157\)/i)
    const at = (id: string) => {
      const tpl = document.createElement('template')
      tpl.innerHTML = html.slice(html.indexOf('<body>') + 6, html.lastIndexOf('</body>'))
      return tpl.content.querySelector(`[data-el-id="${id}"]`)!.outerHTML
    }
    expect(at('body')).toContain('var(--gc-text)')
    expect(at('on-odd')).not.toContain('var(--gc-')
    // a pale grey outside the roles: a variable of its own, readable in the dark set
    const name = /color:\s*var\((--gc-x\d+)\)/.exec(at('grey'))?.[1]
    expect(name).toBeTruthy()
    expect(html).toContain(`:root{${name}:#bbbbbb`)
    const dark = new RegExp(`:root\\[data-theme="dark"\\]\\{[^}]*${name}:(#[0-9a-f]{6})`).exec(
      html,
    )?.[1]
    expect(dark).toBeTruthy()
    expect(contrastRatio(dark!, '#101418')).toBeGreaterThanOrEqual(
      contrastRatio('#bbbbbb', '#ffffff'),
    )
  })

  it("nav-state accents, hover fills and borders take the other scheme's colours", async () => {
    const doc = site()
    const nav = createText({
      id: 'nav',
      text: 'Visit',
      color: '#111111',
      x: 500,
      y: 20,
      width: 100,
      height: 30,
    })
    nav.navState = { style: 'color', color: '#666666' }
    const cta = createText({
      id: 'cta',
      text: 'Book',
      color: '#111111',
      x: 500,
      y: 80,
      width: 100,
      height: 30,
    })
    cta.animations = [
      {
        effect: 'hover-fill',
        trigger: 'hover',
        duration: 160,
        delay: 0,
        order: 0,
        params: { color: '#e8e8e8' },
      },
    ] as TextElement['animations']
    const box = createShape({
      id: 'box',
      fill: '#ffffff',
      stroke: '#c0c0c0',
      strokeWidth: 1,
      x: 500,
      y: 150,
      width: 100,
      height: 60,
    } as Partial<ShapeElement>)
    doc.pages[0]!.elements.push(nav, cta, box)
    const html = (await page(doc))!
    const tpl = document.createElement('template')
    tpl.innerHTML = html.slice(html.indexOf('<body>') + 6, html.lastIndexOf('</body>'))
    const at = (id: string) => tpl.content.querySelector(`[data-el-id="${id}"]`)!.outerHTML
    expect(at('nav')).toMatch(/--nav-c:\s*var\(--gc-x\d+\)/)
    // jsdom drops a style with clip-path: inset(); the fill's colour is the element's own
    const fill = schemeMarkup(
      '<div data-el-id="cta"><div data-motion-part="hover-fill" style="background:#e8e8e8"></div></div>',
      roleOfColour(scheme),
      new Set(),
      new Set(),
      vars(doc),
    )
    expect(fill).toMatch(/background:\s*var\(--gc-x\d+\)/)
    // drawn by the button for its label (data-for), owned by the ground: the label's colours
    const carried = schemeMarkup(
      '<a data-el-id="frame"><div data-motion-part="hover-fill" data-for="cta" data-scheme-owner="ground" style="background:#e8e8e8"></div></a>',
      roleOfColour(scheme),
      new Set(),
      new Set(),
      vars(doc),
    )
    expect(carried).toMatch(/background:\s*var\(--gc-x\d+\)/)
    expect(at('box')).toMatch(/stroke:\s*var\(--gc-x\d+\)/)
  })

  it("the toggle is a 44 px button in a row after the page, in the footer's colours", async () => {
    const doc = site()
    doc.pages[0]!.elements.push(
      createShape({ id: 'foot', fill: '#f2f2f2', x: 0, y: 520, width: 800, height: 80 }),
      createText({
        id: 'foot-text',
        text: '(c) 2026',
        color: '#555555',
        x: 20,
        y: 540,
        width: 200,
        height: 30,
      }),
    )
    const html = (await page(doc))!
    const { css } = schemeExport(scheme, 'Switch')
    expect(css).toContain('.gc-scheme{width:44px;height:44px;')
    expect(css).not.toContain('position:fixed')
    // after the page's frame, never over it
    const frameEnd = html.lastIndexOf('<div class="artboard-scale">')
    const row = html.indexOf('<div class="gc-scheme-row"')
    expect(row).toBeGreaterThan(frameEnd)
    expect(html.slice(row, html.indexOf('</div>', row))).toMatch(
      /style="background:var\(--gc-surface\);color:var\(--gc-muted\)"[^>]*><button[^>]*data-scheme-toggle/,
    )
  })

  it('a texture is written in both schemes and each shows only in its own', async () => {
    const doc = site()
    const grain = (base: string, ink: string) =>
      textureFill({
        kind: 'paper',
        seed: 3,
        scale: 1,
        contrast: 0.5,
        colors: [base, ink],
        blend: 'multiply',
        opacity: 0.3,
        base,
      })
    doc.pages[0]!.backgroundImage = grain('#ffffff', '#e0e0e0')
    ;(doc.pages[0]!.elements[0] as ShapeElement).fillImage = grain('#f2f2f2', '#d0d0d0')
    const dark = useScheme(doc, 'dark', scheme).pages[0]!
    const html = (await page(doc))!
    const body = document.createElement('template')
    body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.lastIndexOf('</body>'))
    const tiles = (set: string) =>
      Array.from(body.content.querySelectorAll(`[data-gc-set="${set}"]`)).map((n) => n.outerHTML)
    // the page's tile and the card's, each in both sets
    expect(tiles('light')).toHaveLength(2)
    expect(tiles('dark')).toHaveLength(2)
    expect(tiles('light').join()).toContain(doc.pages[0]!.backgroundImage!.src)
    expect(tiles('dark').join()).toContain(dark.backgroundImage!.src)
    expect(tiles('dark').join()).toContain((dark.elements[0] as ShapeElement).fillImage!.src)
    // the set not in effect is hidden, by the system's scheme and by the visitor's choice
    const { css } = schemeExport(scheme, 'Switch')
    expect(css).toContain(
      '@media not (prefers-color-scheme:dark){:root:not([data-theme="dark"]) [data-gc-set="dark"]{display:none}}',
    )
    expect(css).toContain(':root[data-theme="light"] [data-gc-set="dark"]{display:none}')
    expect(css).toContain(':root:not([data-theme="light"]) [data-gc-set="light"]{display:none}')
    expect(css).toContain(':root[data-theme="dark"] [data-gc-set="light"]{display:none}')
  })

  it("a shader background carries the other scheme's colours in its plan", async () => {
    const doc = site()
    const sky = doc.pages[0]!.elements[0] as ShapeElement
    sky.deco = 'ground'
    sky.fill = '#ffffff'
    sky.animations = [
      {
        effect: 'shader-bg',
        duration: 20000,
        delay: 0,
        trigger: 'loop',
        order: 0,
        params: { preset: 'aurora', colors: '#ffffff,#2255cc,#ffffff,#2255cc' },
      },
    ]
    const p = doc.pages[0]!
    const timeline = buildTimeline(p, pageContext(doc, p))
    const plan = () => timeline.loops!.find((s) => s.id === sky.id)!.gl!
    const shown = plan().c
    schemeShaders(timeline, p, pageInScheme(p, scheme, 'dark'), 'dark')
    // the shown colours stay; the dark ones (the fill and its pair, the surface) beside them
    expect(plan().c).toEqual(shown)
    expect(plan().o).toEqual(
      presetColors('aurora', '#101418,#1c2128,#101418,#1c2128').flatMap(hexRgb),
    )
    expect(plan().od).toBe(true)
    // nothing to add when the other scheme draws it the same
    const same = buildTimeline(p, pageContext(doc, p))
    schemeShaders(same, p, p, 'dark')
    expect(same.loops![0]!.gl!.o).toBeUndefined()
    // the export writes it into the page's plan
    expect((await page(doc))!).toContain('"od":true')
  })

  it('the toggle keeps the choice and survives a storage that throws', () => {
    const { script, toggle } = schemeExport(scheme, 'Switch')
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    })
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    document.body.innerHTML = toggle
    new Function(script)()
    document.querySelector<HTMLButtonElement>('[data-scheme-toggle]')!.click()
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(store.get(SCHEME_KEY)).toBe('dark')
    document
      .querySelector<HTMLButtonElement>('[data-scheme-toggle] svg')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    // a stored choice applies when the page opens
    document.documentElement.removeAttribute('data-theme')
    store.set(SCHEME_KEY, 'dark')
    new Function(script)()
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    // a storage that throws: the toggle still switches
    const broken = () => {
      throw new Error('denied')
    }
    vi.stubGlobal('localStorage', { getItem: broken, setItem: broken })
    document.documentElement.removeAttribute('data-theme')
    expect(() => new Function(script)()).not.toThrow()
    document.querySelector<HTMLButtonElement>('[data-scheme-toggle]')!.click()
    expect(document.documentElement.getAttribute('data-theme')).not.toBeNull()
    // the script never sizes or lays out anything
    expect(script).not.toMatch(/style|width|height|offset|getBoundingClientRect/)
  })

  it('decks and designs export without a scheme or toggle', async () => {
    for (const kind of ['deck', 'design'] as DocKind[]) {
      const files = await exportHtmlFiles(site(kind), kind, { scheme })
      for (const [name, file] of files)
        if (name.endsWith('.html')) {
          expect(file).not.toContain('--gc-')
          expect(file).not.toContain('data-scheme-toggle')
        }
    }
    const app = (await page(site('app'), 'app'))!
    expect(app).toContain('data-scheme-toggle')
  })

  it('a written colour map is used in place of the live conversion', async () => {
    const doc = site()
    const map = { [doc.pages[0]!.id]: { body: { text: { '#111111': '#abcdef' } } } }
    const files = await exportHtmlFiles(doc, 'site', { scheme: { ...scheme, map } })
    const html = files.get('index.html') as string
    expect(html).toMatch(/:root\[data-theme="dark"\]\{--gc-x0:#abcdef\}/)
    expect(html).toContain('var(--gc-x0)')
  })

  it('a colour the written map does not hold is worked out as before (an element added after it was written)', async () => {
    const doc = site()
    const map = { [doc.pages[0]!.id]: { body: { text: { '#111111': '#abcdef' } } } }
    doc.pages[0]!.elements.push(
      createText({
        id: 'grey',
        text: 'Hours',
        color: '#bbbbbb',
        x: 500,
        y: 400,
        width: 100,
        height: 20,
      }),
    )
    const live = (await exportHtmlFiles(doc, 'site', { scheme })).get('index.html') as string
    const html = (await exportHtmlFiles(doc, 'site', { scheme: { ...scheme, map } })).get(
      'index.html',
    ) as string
    // the map wins where it holds a colour
    expect(html).toMatch(/--gc-x\d+:#abcdef/)
    // the added grey takes the colour the live conversion gives it
    const grey = (s: string) => {
      const el = s.slice(s.indexOf('data-el-id="grey"'), s.indexOf('>Hours'))
      const v = /var\(--gc-(x\d+)\)/.exec(el)?.[1]
      return v
        ? new RegExp(`:root\\[data-theme="dark"\\]\\{[^}]*--gc-${v}:(#[0-9a-f]{6})`).exec(s)?.[1]
        : undefined
    }
    expect(grey(live)).toMatch(/^#[0-9a-f]{6}$/)
    expect(grey(html)).toBe(grey(live))
  })
})
