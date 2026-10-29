// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Light and dark in the web export (docs/spec/editors.md, Light and dark colours).
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ArtboardDocument, ColorScheme, DocKind, ShapeElement } from '../../types'
import { createDocument, createShape, createText } from '../../utils/factory'
import { exportHtmlFiles } from './bundle'
import { SCHEME_KEY, schemeExport, schemeMarkup } from './scheme'
import { roleOfColour, useScheme } from '../../utils/scheme'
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
    createShape({ id: 'card', fill: '#f2f2f2', stroke: '#dddddd', strokeWidth: 1, x: 0, y: 0, width: 200, height: 100 } as Partial<ShapeElement>),
    createShape({ id: 'half', fill: '#2255cc80', x: 300, y: 0, width: 100, height: 100 }),
    createShape({ id: 'odd', fill: '#7a3e9d', x: 0, y: 300, width: 400, height: 200 }),
    createText({ id: 'body', text: 'Hello', color: '#111111', x: 500, y: 300, width: 200, height: 40 }),
    createText({ id: 'on-odd', text: 'Kept', color: '#ffffff', x: 50, y: 350, width: 200, height: 40 }),
  ]
  return doc
}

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

  it('colours not tied to a role stay literal', async () => {
    const html = (await page(site()))!
    expect(html).toMatch(/#7a3e9d|rgb\(122, 62, 157\)/i)
    const at = (id: string) => {
      const tpl = document.createElement('template')
      tpl.innerHTML = html.slice(html.indexOf('<body>') + 6, html.lastIndexOf('</body>'))
      return tpl.content.querySelector(`[data-el-id="${id}"]`)!.outerHTML
    }
    expect(at('body')).toContain('var(--gc-text)')
    // what lies on a colour of its own keeps its colours
    expect(at('on-odd')).not.toContain('var(--gc-')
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
    document.querySelector<HTMLButtonElement>('[data-scheme-toggle] svg')!.dispatchEvent(
      new MouseEvent('click', { bubbles: true }),
    )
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
})
