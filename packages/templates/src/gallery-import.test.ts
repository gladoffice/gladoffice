// SPDX-License-Identifier: MIT
// TheGallery sites imported as website templates (docs/spec/template-semantics.md,
// Imported website templates): identity and credit, and the pure steps of the import tool.
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  applyReplacements,
  clipToConvex,
  galleryId,
  mapLinks,
  parsePath,
  pathToShape,
  restack,
} from '../tools/gallery/core.mjs'
import { loadCatalog, validateTemplate } from '../scripts/validate-core.mjs'

const ROOT = join(__dirname, '..')
const SITES = JSON.parse(readFileSync(join(ROOT, 'tools/gallery/sites.json'), 'utf8'))

describe('gallery template identity', () => {
  it('an imported template credits its source and its id follows the frozen site list', () => {
    expect(SITES.sites).toHaveLength(50)
    expect(galleryId('betonbrut', SITES.sites)).toBe('website-betonbrut-tg07')
    expect(galleryId('nordlys', SITES.sites)).toBe('website-nordlys-tg38')
    expect(() => galleryId('nowhere', SITES.sites)).toThrow()
    const files = readdirSync(join(ROOT, 'templates')).filter((f) => /-tg\d\d\.json$/.test(f))
    expect(files.length).toBeGreaterThan(0)
    for (const f of files) {
      const t = JSON.parse(readFileSync(join(ROOT, 'templates', f), 'utf8'))
      expect(t.source?.collection, f).toBe('TheGallery')
      expect(t.id).toBe(galleryId(t.source.site, SITES.sites))
      expect(t.source).toEqual({
        collection: 'TheGallery',
        site: t.source.site,
        url: `https://github.com/GuyWithTwoCats/TheGallery/tree/main/sites/${t.source.site}`,
        license: 'MIT',
        copyright: 'Copyright (c) 2026 Kyle Provost',
      })
      expect(t.category).toBe('website')
      expect(t.width).toBe(1440)
      expect(t.height).toBe(900)
      // no credit to the model that built the site survives the cleaning
      expect(JSON.stringify(t.pages)).not.toMatch(/\bClaude\b/i)
    }
  })

  it('source is only on gallery templates and notes are strings', async () => {
    const cat = await loadCatalog()
    const base = JSON.parse(
      readFileSync(join(ROOT, 'templates', 'website-betonbrut-tg07.json'), 'utf8'),
    )
    expect(validateTemplate(base, 'website-betonbrut-tg07.json', cat)).toEqual([])
    const elsewhere = { ...base, id: 'website-elsewhere-g1' }
    expect(validateTemplate(elsewhere, 'website-elsewhere-g1.json', cat).join('\n')).toMatch(
      /source/,
    )
    const bad = { ...base, source: { ...base.source, license: 'CC0-1.0' } }
    expect(validateTemplate(bad, 'website-betonbrut-tg07.json', cat).join('\n')).toMatch(
      /source/,
    )
    const missing = { ...base, source: undefined }
    expect(validateTemplate(missing, 'website-betonbrut-tg07.json', cat).join('\n')).toMatch(
      /source/,
    )
    const notes = { ...base, notes: ['ok', 3] }
    expect(validateTemplate(notes, 'website-betonbrut-tg07.json', cat).join('\n')).toMatch(
      /notes/,
    )
  })
})

describe('gallery import tool', () => {
  it('an SVG path becomes a shape in its own box, arcs as curves', () => {
    // a horizontal line at y = 540 in an SVG scaled 2× and moved by (10, 20)
    const flat = pathToShape('M60 540 H1040', [2, 0, 0, 2, 10, 20])
    expect(flat.x).toBe(130)
    expect(flat.width).toBe(1960)
    // a zero-height line still gets a box, its path through the middle
    expect(flat.height).toBeGreaterThan(0)
    expect(flat.path).toBe('M0 50 L100 50')
    const tri = pathToShape('M0 0 L100 0 L50 50 Z', [1, 0, 0, 1, 0, 0])
    expect(tri).toMatchObject({ x: 0, y: 0, width: 100, height: 50 })
    expect(tri.path).toBe('M0 0 L100 0 L50 100 Z')
    // relative commands, H/V and S/T are made absolute
    expect(parsePath('m10 10 h5 v5 l-5 0 z').map((s) => s[0])).toEqual(['M', 'L', 'L', 'L', 'Z'])
    // an arc becomes cubic curves inside the arc's box
    const arc = pathToShape('M0 50 A50 50 0 0 1 100 50', [1, 0, 0, 1, 0, 0])
    expect(arc.path).toMatch(/^M0 100 C/)
    expect(arc.path).not.toMatch(/A/)
    expect(arc.height).toBeCloseTo(50, 0)
  })

  it('a hatch line is clipped to a convex clip path', () => {
    const square = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ]
    expect(
      clipToConvex(
        [
          [
            [-5, 5],
            [15, 5],
          ],
        ],
        square,
      ),
    ).toEqual([
      [
        [0, 5],
        [10, 5],
      ],
    ])
    // a segment outside the polygon disappears
    expect(
      clipToConvex(
        [
          [
            [20, 20],
            [30, 30],
          ],
        ],
        square,
      ),
    ).toEqual([])
  })

  it('sections are restacked into the plan’s pages with the header and footer on each', () => {
    const draft = {
      width: 1440,
      sections: [
        { key: 'head', y: 0, height: 80 },
        { key: 'hero', y: 0, height: 900 },
        { key: 'about', y: 900, height: 600 },
        { key: 'work', y: 1500, height: 2700 },
        { key: 'foot', y: 4200, height: 500 },
      ],
      elements: [
        { section: 'head', el: { id: 'head-t1', type: 'text', x: 40, y: 20, width: 100, height: 20 } },
        { section: 'hero', el: { id: 'hero-t1', type: 'text', x: 40, y: 300, width: 100, height: 20 } },
        { section: 'about', el: { id: 'about-t1', type: 'text', x: 40, y: 1000, width: 100, height: 20 } },
        { section: 'work', el: { id: 'work-t1', type: 'text', x: 40, y: 1600, width: 100, height: 20 } },
        { section: 'work', el: { id: 'work-t2', type: 'text', x: 40, y: 3900, width: 100, height: 20 } },
        { section: 'foot', el: { id: 'foot-t1', type: 'text', x: 40, y: 4300, width: 100, height: 20 } },
      ],
    }
    const plan = {
      header: 'head',
      footer: 'foot',
      crop: { work: [0, 900] },
      pages: [
        { id: 'home', name: 'Home', role: 'home', sections: ['hero', 'about'] },
        { id: 'work', name: 'Work', role: 'work', sections: ['work'] },
      ],
    }
    const pages = restack(draft, plan)
    expect(pages.map((p) => p.id)).toEqual(['home', 'work'])
    expect(pages[0].height).toBe(900 + 600 + 500)
    expect(pages[1].height).toBe(900 + 500)
    const groups = pages[1].elements.map((g: { id: string; y: number }) => [g.id, g.y])
    expect(groups).toEqual([
      ['work', 0],
      ['foot', 900],
      ['head', 0],
    ])
    // children are relative to their section; the crop drops what lies below it
    const work = pages[1].elements[0]
    expect(work.children.map((c: { id: string; y: number }) => [c.id, c.y])).toEqual([
      ['work-t1', 100],
    ])
    // the header and the footer keep their ids on every page
    expect(pages[0].elements.at(-1).id).toBe('head')
    expect(pages[0].elements.at(-2).children[0].id).toBe('foot-t1')
  })

  it('nav links reach the section on its page, and the footer on the page they are on', () => {
    const nav = () => ({
      id: 'head',
      type: 'group',
      children: [
        { id: 'head-t1', type: 'text', link: { url: '#top' } },
        { id: 'head-t2', type: 'text', link: { url: '#about' } },
        { id: 'head-t3', type: 'text', link: { url: '#work' } },
        { id: 'head-t4', type: 'text', link: { url: '#foot' } },
        { id: 'head-t5', type: 'text', link: { url: '#gone' } },
      ],
    })
    const pages = [
      { id: 'home', elements: [{ id: 'hero' }, { id: 'about' }, { id: 'foot' }, nav()] },
      { id: 'work', elements: [{ id: 'work' }, { id: 'foot' }, nav()] },
    ]
    const plan = { footer: 'foot', links: { top: 'home', about: 'home', work: 'work', foot: 'home' } }
    mapLinks(pages, plan)
    const links = (i: number) =>
      (pages[i]!.elements.at(-1) as { children: { link?: unknown }[] }).children.map((c) => c.link)
    expect(links(0)).toEqual([
      { page: 'home' },
      { page: 'home', element: 'about' },
      { page: 'work' },
      { page: 'home', element: 'foot' },
      undefined,
    ])
    // on the second page the footer link stays on that page
    expect(links(1)[3]).toEqual({ page: 'work', element: 'foot' })
  })

  it('replacements are applied to every text and run', () => {
    const t = {
      pages: [
        {
          elements: [
            {
              type: 'group',
              children: [
                {
                  type: 'text',
                  text: 'Built by Claude\nCall +33 4 91 60 22 14',
                  paragraphs: [
                    { runs: [{ text: 'Built by Claude' }] },
                    { runs: [{ text: 'Call ' }, { text: '+33 4 91 60 22 14' }] },
                  ],
                },
              ],
            },
          ],
        },
      ],
    }
    const unused = applyReplacements(t, [
      { from: 'Built by Claude', to: 'Cast in Marseille' },
      { from: '+33 4 91 60 22 14', to: '+33 4 00 00 00 00' },
      { from: 'not there', to: 'x' },
    ])
    const el = t.pages[0].elements[0].children[0]
    expect(el.text).toBe('Cast in Marseille\nCall +33 4 00 00 00 00')
    expect(el.paragraphs[1].runs[1].text).toBe('+33 4 00 00 00 00')
    expect(unused).toEqual(['not there'])
  })
})
