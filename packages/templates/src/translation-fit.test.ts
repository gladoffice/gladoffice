// SPDX-License-Identifier: MIT
// Real exports: translation fit follows the layout a reader receives.
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { check } from '../tools/translations.mjs'

const stack = {
  direction: 'column',
  gap: 16,
  padding: { t: 24, r: 24, b: 24, l: 24 },
  align: 'start',
  justify: 'start',
}
function fixture(category = 'website') {
  return {
    id: 'fit-fixture',
    name: 'Translation fit',
    category,
    width: category === 'mobile-app' ? 390 : 1440,
    height: 200,
    pages: [
      {
        id: 'p1',
        background: '#ffffff',
        autoLayout: stack,
        elements: [
          {
            id: 'title',
            type: 'text',
            role: 'title',
            text: 'Hello',
            x: 24,
            y: 24,
            width: 240,
            height: 24,
            rotation: 0,
            opacity: 1,
            fontFamily: 'Source Sans 3',
            fontSize: 20,
            fontWeight: 400,
            lineHeight: 1.2,
            letterSpacing: 0,
            color: '#000000',
            layout: { width: 'fixed', height: 'hug' },
          },
        ],
      },
    ],
  }
}
function store(template: ReturnType<typeof fixture>, value: string) {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-fit-'))
  mkdirSync(join(root, 'templates'))
  mkdirSync(join(root, 'translations', 'fr'), { recursive: true })
  writeFileSync(join(root, 'templates', `${template.id}.json`), JSON.stringify(template))
  const path = join(root, 'translations', 'fr', `${template.id}.json`)
  writeFileSync(path, JSON.stringify({ texts: { 'p1/title': value } }))
  return { ids: [template.id], lang: 'fr', root, path }
}

describe('translation fit in real exports', () => {
  it('repaired websites keep source and translated text inside every export width', async () => {
    const ids = [
      'website-the-family-matinee-g10659',
      'website-taipei-walking-brushbook-g6715',
      'website-tunis-listening-evening-g10686',
    ]
    const root = mkdtempSync(join(tmpdir(), 'gladoffice-repaired-fit-'))
    mkdirSync(join(root, 'templates'))
    mkdirSync(join(root, 'translations', 'fr'), { recursive: true })
    for (const id of ids) {
      writeFileSync(
        join(root, 'templates', `${id}.json`),
        readFileSync(new URL(`../templates/${id}.json`, import.meta.url)),
      )
      // A metadata-only translation exercises the complete, unchanged source page.
      writeFileSync(join(root, 'translations', 'fr', `${id}.json`), '{"texts":{}}')
    }
    for (const opts of [{ root }, {}]) {
      const results = await check({ ids, lang: 'fr', ...opts })
      expect(results).toHaveLength(ids.length)
      for (const result of results) expect(result.remaining, result.id).toEqual([])
    }
  }, 120_000)

  it('auto-layout translations grow without shrinking in website and app exports', async () => {
    for (const category of ['website', 'mobile-app']) {
      const opts = store(fixture(category), 'Un lieu pour créer et partager ensemble. '.repeat(6))
      const [result] = await check({ ...opts, fixSizes: true })
      expect(result.remaining, category).toEqual([])
      expect(result.fixed, category).toEqual([])
      expect(JSON.parse(readFileSync(opts.path, 'utf8')).sizes).toBeUndefined()
    }
  }, 60_000)

  it('translation fit checks every export width and reports clipped or offscreen text', async () => {
    const template = fixture()
    template.pages[0]!.autoLayout = { ...stack, padding: { ...stack.padding, b: 160 } }
    const title = template.pages[0]!.elements[0]!
    Object.assign(title, {
      x: 24,
      width: 200,
      layout: { absolute: true, constraints: { h: 'left', v: 'top' } },
      responsive: { tablet: { x: 740 }, phone: { x: 370 } },
    })
    const [result] = await check(store(template, 'Bienvenue chez nous'))
    expect(result.remaining).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'p1/title', problem: expect.stringContaining('768px') }),
        expect.objectContaining({ key: 'p1/title', problem: expect.stringContaining('390px') }),
      ]),
    )
    expect(result.remaining.some((r: { problem: string }) => r.problem.includes('1280px'))).toBe(
      false,
    )
    expect(result.remaining.some((r: { problem: string }) => r.problem.includes('clipped'))).toBe(
      true,
    )
  }, 60_000)

  it('fixed instrument tapes may keep labels above the viewport', async () => {
    const template = fixture()
    const label = {
      ...template.pages[0]!.elements[0]!,
      y: 0,
      width: 200,
      height: 24,
      layout: { absolute: true, constraints: { h: 'left', v: 'top' } },
    }
    template.pages[0]!.elements = [
      {
        id: 'tape',
        type: 'group',
        x: 0,
        y: -200,
        width: 240,
        height: 1000,
        rotation: 0,
        opacity: 1,
        children: [label],
        layout: { absolute: true, pin: 'stay', constraints: { h: 'left', v: 'top' } },
      },
    ] as unknown as (typeof template.pages)[0]['elements']
    const [result] = await check(store(template, 'Depth reference'))
    expect(result.remaining).toEqual([])
  }, 60_000)

  it('fix-sizes repairs horizontal overflow in auto-layout exports', async () => {
    const template = fixture()
    Object.assign(template.pages[0]!.elements[0]!, {
      width: 342,
      height: 60,
      fontSize: 40,
      wrap: false,
    })
    const opts = store(template, 'WWWWWWWWWWWW')
    const [before] = await check(opts)
    expect(before.remaining.length).toBeGreaterThan(0)
    const [after] = await check({ ...opts, fixSizes: true })
    expect(after.remaining).toEqual([])
    expect(after.fixed).toEqual([expect.objectContaining({ key: 'p1/title' })])
    const size = JSON.parse(readFileSync(opts.path, 'utf8')).sizes['p1/title']
    expect(size).toBeGreaterThanOrEqual(28)
    expect(size).toBeLessThan(40)
  }, 60_000)

  it('absolute-layout translations keep the original height limit', async () => {
    const template = fixture()
    delete (template.pages[0] as { autoLayout?: unknown }).autoLayout
    const [result] = await check(
      store(template, 'Un lieu pour créer et partager ensemble. '.repeat(6)),
    )
    expect(result.remaining).toEqual([
      expect.objectContaining({ key: 'p1/title', problem: expect.stringContaining('taller than') }),
    ])
  }, 60_000)

  it('exported CTA copies report their source text', async () => {
    const template = fixture()
    Object.assign(template.pages[0]!, { responsive: { phone: { ctaBar: 'title' } } })
    Object.assign(template.pages[0]!.elements[0]!, {
      width: 342,
      height: 60,
      fontSize: 40,
      wrap: false,
    })
    const [result] = await check(store(template, 'WWWWWWWWWWWWW'))
    expect(result.remaining.length).toBeGreaterThan(0)
    expect(result.remaining.every((r: { key: string }) => r.key === 'p1/title')).toBe(true)
  }, 60_000)

  it('auto-layout fit checks pages with unchanged text', async () => {
    const template = fixture()
    Object.assign(template.pages[0]!.elements[0]!, {
      text: 'WWWWWWWWWWWWW',
      width: 342,
      height: 60,
      fontSize: 40,
      wrap: false,
    })
    const opts = store(template, 'unused')
    writeFileSync(opts.path, JSON.stringify({ texts: {}, name: 'Nom traduit' }))
    const [result] = await check(opts)
    expect(result.remaining).toEqual([
      expect.objectContaining({ key: 'p1/title', problem: expect.stringContaining('390px') }),
    ])
  }, 60_000)
})
