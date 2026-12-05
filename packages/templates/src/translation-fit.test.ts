// SPDX-License-Identifier: MIT
// Real exports: translation fit follows the layout a reader receives.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, afterAll } from 'vitest'
import { check, checkTemplate } from '../tools/translations.mjs'
import {
  acceptedCollisions,
  acceptedPairs,
  filmCollisions,
  newCollisions,
  readAccepted,
} from '../tools/lib/ink-collisions.mjs'
import { inlineAssetsForRender, withRenderPage } from '../tools/lib/browser.mjs'
import { readFamilies, readTemplate, readerTranslation } from '../scripts/build-translations.mjs'
import { detectTemplateLanguage } from '../scripts/detect-lang.mjs'

const tempDirs: string[] = []
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

/** a new folder in the OS temp dir, removed after this file's tests */
function tempDir(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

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
  const root = tempDir('gladoffice-fit-')
  mkdirSync(join(root, 'templates'))
  mkdirSync(join(root, 'translations', 'fr'), { recursive: true })
  writeFileSync(join(root, 'templates', `${template.id}.json`), JSON.stringify(template))
  const path = join(root, 'translations', 'fr', `${template.id}.json`)
  writeFileSync(path, JSON.stringify({ texts: { 'p1/title': value } }))
  return { ids: [template.id], lang: 'fr', root, path }
}

describe('translation fit in real exports', () => {
  it('shipped layout repairs keep source and translated exports readable at every width', async () => {
    const families = readFamilies()
    await withRenderPage(async (page: any) => {
      const context = await page.context().browser().newContext({ reducedMotion: 'reduce' })
      const render = await context.newPage()
      const exported = await context.newPage()
      try {
        await render.goto(page.url())
        await render.waitForFunction(() => typeof (window as any).__exportHtml === 'function')
        for (const id of ['website-modra-tlapka-g30076', 'website-room-questions-studio-g6459']) {
          const template = readTemplate(id)
          for (const lang of [detectTemplateLanguage(template, families), 'fr']) {
            const translation = (await readerTranslation(template, lang, undefined, families)) ?? {
              texts: {},
            }
            const result = await checkTemplate(render, template, translation, lang, {
              fixSizes: false,
              shots: null,
              inline: inlineAssetsForRender,
              exported,
            })
            expect(result.remaining, `${id} (${lang})`).toEqual([])
          }
        }
      } finally {
        await context.close()
      }
    })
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

  it('fix-sizes turns a stacked vertical box whose Latin word is wider than the column', async () => {
    const template = fixture('poster')
    delete (template.pages[0] as { autoLayout?: unknown }).autoLayout
    Object.assign(template.pages[0]!.elements[0]!, {
      text: '日\n曜\n定\n休',
      x: 100,
      width: 30,
      height: 120,
      fontSize: 20,
      fontFamily: 'Noto Serif JP',
      layout: undefined,
    })
    // two lines: thicker than the 30 px column once turned, within twice its width
    const opts = store(template, 'Closed\nSundays')
    const [before] = await check(opts)
    expect(before.remaining).toEqual([
      expect.objectContaining({ key: 'p1/title', problem: expect.stringContaining('wider than') }),
    ])
    const [after] = await check({ ...opts, fixSizes: true })
    expect(after.remaining).toEqual([])
    expect(after.fixed).toEqual([{ key: 'p1/title', turned: true }])
    const stored = JSON.parse(readFileSync(opts.path, 'utf8'))
    expect(stored.turns).toEqual(['p1/title'])
    expect(stored.sizes).toBeUndefined()
    // short words that fit the column keep it
    writeFileSync(opts.path, JSON.stringify({ texts: { 'p1/title': 'S\nU\nN' } }))
    const [words] = await check({ ...opts, fixSizes: true })
    expect(words.remaining).toEqual([])
    expect(JSON.parse(readFileSync(opts.path, 'utf8')).turns).toBeUndefined()
  }, 60_000)

  it('the fit check flags a Latin word broken across lines in a stacked vertical box', async () => {
    // the business card g2238's opening hours: "am" fits by the word estimate, yet the
    // browser sets it letter by letter in the 16 px column
    const template = fixture('card')
    delete (template.pages[0] as { autoLayout?: unknown }).autoLayout
    Object.assign(template.pages[0]!.elements[0]!, {
      text: '営\n業\n \n十\n一\n時',
      x: 254,
      y: 30,
      width: 16,
      height: 160,
      fontSize: 10.5,
      lineHeight: 1.12,
      align: 'center',
      fontFamily: 'Source Serif 4',
      layout: undefined,
    })
    const opts = store(template, '11\nam\n–\n7\npm')
    const [before] = await check(opts)
    expect(before.remaining).toEqual([
      expect.objectContaining({ key: 'p1/title', problem: expect.stringContaining('broken') }),
    ])
    const [after] = await check({ ...opts, fixSizes: true })
    expect(after.fixed).toContainEqual({ key: 'p1/title', turned: true })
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

  it('the fit check flags a translated text that runs into a picture or another text', async () => {
    // a one-line title above a picture and a subtitle, as on a cover slide
    const template = fixture('presentation')
    delete (template.pages[0] as { autoLayout?: unknown }).autoLayout
    Object.assign(template, { width: 1920, height: 1080 })
    Object.assign(template.pages[0]!.elements[0]!, {
      text: 'A place to land.',
      width: 1720,
      height: 372,
      fontSize: 155,
      autoHeight: false,
    })
    const elements = template.pages[0]!.elements as Record<string, unknown>[]
    elements.push(
      {
        ...elements[0]!,
        id: 'lead',
        role: 'subtitle',
        text: 'A small entry.',
        y: 240,
        height: 60,
        fontSize: 46,
      },
      {
        id: 'pic',
        type: 'image',
        role: 'picture',
        src: '',
        x: 1500,
        y: 180,
        width: 400,
        height: 400,
        rotation: 0,
        opacity: 1,
      },
    )
    // the source's own overlaps (the title's box over the subtitle) are by design
    const fits = await check(store(template, 'Un lugar.'))
    expect(fits[0].remaining).toEqual([])
    const opts = store(template, 'Un lugar donde llegar al fin.')
    const [before] = await check(opts)
    expect(before.remaining).toEqual([
      expect.objectContaining({
        key: 'p1/title',
        problem: expect.stringMatching(/^runs into (lead|pic)/),
      }),
    ])
    const [after] = await check({ ...opts, fixSizes: true })
    expect(after.fixed).toEqual([expect.objectContaining({ key: 'p1/title' })])
    expect(after.remaining).toEqual([])
  }, 60_000)

  it('a collision is blamed on the text that ran into its neighbour, not designed overlaps', () => {
    const text = (...rects: number[][]) => ({ text: true, rects })
    const source = {
      title: text([0, 0, 500, 100]),
      lead: text([0, 150, 300, 200]),
      photo: { text: false, rects: [[0, 300, 1000, 700]] },
      caption: text([100, 400, 400, 450]),
    }
    const translated = {
      ...source,
      // the title wraps onto the lead; the caption, set on the photo, grows along it
      title: text([0, 0, 500, 100], [0, 120, 400, 220]),
      caption: text([100, 400, 700, 450]),
    }
    const found = newCollisions(translated, source, ['title', 'lead', 'caption']) as Record<
      string,
      { id: string }[]
    >
    expect(Object.keys(found)).toEqual(['title'])
    expect(found.title!.map((o) => o.id)).toEqual(['lead'])
  })

  it('a film counts an overlap only between elements on screen together', () => {
    // the paused page: the title wraps onto the next line and onto a badge
    const paused = {
      title: [
        { id: 'next', more: 0.2 },
        { id: 'badge', more: 0.1 },
      ],
    }
    // the film shows the title with the badge, the next line only later
    const shown = [['title', 'badge'], ['next']]
    expect(filmCollisions(paused, shown)).toEqual({ title: [{ id: 'badge', more: 0.1 }] })
    expect(filmCollisions(paused, [['title'], ['next', 'badge']])).toEqual({})
    expect(filmCollisions(paused, [['title', 'next', 'badge']])).toEqual(paused)
  })

  it('an accepted overlap is skipped and an unlisted one still fails', () => {
    const accepted = [
      {
        template: 'film',
        element: 'title',
        with: ['sky'],
        langs: ['fr'],
        reason: 'on the sky band',
      },
    ]
    const found = {
      title: [
        { id: 'sky', more: 0.2 },
        { id: 'badge', more: 0.1 },
      ],
      lead: [{ id: 'sky', more: 0.1 }],
    }
    // the listed pair goes; the same text on another element, and another text, stay
    expect(acceptedCollisions(found, accepted, 'film', 'fr')).toEqual({
      title: [{ id: 'badge', more: 0.1 }],
      lead: [{ id: 'sky', more: 0.1 }],
    })
    expect(
      acceptedCollisions({ title: [{ id: 'sky', more: 0.2 }] }, accepted, 'film', 'fr'),
    ).toEqual({})
    // another language or another template keeps the collision
    expect(acceptedCollisions(found, accepted, 'film', 'es')).toEqual(found)
    expect(acceptedCollisions(found, accepted, 'other', 'fr')).toEqual(found)
  })

  it('the text-breaks scan skips the overlaps accepted for the source text', () => {
    const accepted = [
      { template: 'a', element: 'amp', with: ['title', 'body'], langs: ['source'], reason: 'x' },
      { template: 'a', element: 'big', with: ['eyebrow'], langs: ['fr'], reason: 'y' },
      { template: 'b', element: 'amp', with: ['lead'], langs: ['source', 'fr'], reason: 'z' },
    ]
    expect(acceptedPairs(accepted, 'a')).toEqual([
      ['amp', 'title'],
      ['amp', 'body'],
    ])
    expect(acceptedPairs(accepted, 'b')).toEqual([['amp', 'lead']])
    expect(acceptedPairs(accepted, 'c')).toEqual([])
  })

  it('accepted overlaps name existing templates and elements', () => {
    type El = { id: string; children?: El[] }
    const ids = (els: El[]): string[] => els.flatMap((el) => [el.id, ...ids(el.children ?? [])])
    for (const entry of readAccepted()) {
      const template = readTemplate(entry.template)
      const all = template.pages.flatMap((p) => ids(p.elements as El[]))
      for (const id of [entry.element, ...entry.with])
        expect(all, `${entry.template} ${id}`).toContain(id)
      expect(entry.reason.trim()).not.toBe('')
      expect(entry.langs.length).toBeGreaterThan(0)
    }
  })

  it('the fit check of a film ignores texts the film never shows together', async () => {
    // a film scene: a title that fades out, then a caption where its second line would be
    const template = fixture('video')
    delete (template.pages[0] as { autoLayout?: unknown }).autoLayout
    Object.assign(template, { width: 1080, height: 1080 })
    const fades = (from: number, to: number) => ({
      effect: 'keyframes',
      duration: 1000,
      delay: 0,
      trigger: 'auto',
      order: 0,
      at: 0,
      params: {
        kf: JSON.stringify([
          { offset: 0, opacity: from },
          { offset: 0.8, opacity: from },
          { offset: 1, opacity: to },
        ]),
      },
    })
    Object.assign(template.pages[0]!.elements[0]!, {
      text: 'A place to land.',
      y: 100,
      width: 1000,
      height: 400,
      fontSize: 90,
      autoHeight: false,
      animation: fades(1, 0),
    })
    const elements = template.pages[0]!.elements as Record<string, unknown>[]
    const caption = {
      ...elements[0]!,
      id: 'caption',
      role: 'subtitle',
      text: 'Later.',
      y: 240,
      height: 100,
      animation: { effect: 'fade', duration: 300, delay: 0, trigger: 'auto', order: 1, at: 1200 },
    }
    elements.push(caption)
    const [film] = await check(store(template, 'Un lugar donde llegar al fin.'))
    expect(film.remaining).toEqual([])
    expect(film.dropped).toBe(1)
    // the same caption on screen with the title from the start: the overlap is real
    caption.animation = { ...fades(1, 1), order: 1 }
    const [shown] = await check(store(template, 'Un lugar donde llegar al fin.'))
    expect(shown.remaining).toEqual([
      expect.objectContaining({
        key: 'p1/title',
        problem: expect.stringMatching(/^runs into caption/),
      }),
    ])
    expect(shown.dropped).toBe(0)
  }, 300_000)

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
