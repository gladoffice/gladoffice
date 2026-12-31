// SPDX-License-Identifier: MIT
// The validator knows every element type the editor makes, and lets a saved document
// keep fonts that are not GladOffice fonts, which templates may not (docs/spec/agent-editors.md).
import { readFileSync } from 'node:fs'
import { SLIDE_STEPS } from '@gladoffice/artboard/types'
import { describe, expect, it } from 'vitest'
import {
  loadCatalog,
  motionProblems,
  validateDocument,
  validateTemplate,
} from '../scripts/validate-core.mjs'
import { readLooks, readMotionNames, readMotions, readStyles } from '../scripts/style-names.mjs'
import * as rules from '../scripts/validate-rules.mjs'
import { TEMPLATE_CATEGORIES } from './categories'

const sizeOf = (category: string) => {
  const { width, height } = TEMPLATE_CATEGORIES.find((c) => c.id === category)!
  return { width, height }
}

const cat = loadCatalog()

const box = { x: 100, y: 100, width: 400, height: 200, rotation: 0, opacity: 1 }

const table = (extra: Record<string, unknown> = {}) => ({
  id: 'tbl',
  type: 'table',
  ...box,
  columns: [200, 200],
  rows: [
    { height: 100, cells: [{ text: 'A' }, { text: 'B', fill: '#eeeeee' }] },
    { height: 100, cells: [{ text: 'C' }, { text: '' }] },
  ],
  fontFamily: 'Inter',
  fontSize: 24,
  fontWeight: 400,
  italic: false,
  underline: false,
  strike: false,
  color: '#1f232d',
  align: 'left',
  lineHeight: 1.2,
  letterSpacing: 0,
  padding: 10,
  borderColor: '#9aa1ad',
  borderWidth: 1,
  ...extra,
})

const chart = (extra: Record<string, unknown> = {}) => ({
  id: 'chr',
  type: 'chart',
  ...box,
  chart: {
    type: 'column',
    categories: ['Q1', 'Q2'],
    series: [{ name: 'Sales', values: [1, null] }],
    legend: 'bottom',
    ...extra,
  },
})

const media = (extra: Record<string, unknown> = {}) => ({
  id: 'vid',
  type: 'media',
  ...box,
  kind: 'video',
  src: 'data:video/mp4;base64,AAAA',
  mimeType: 'video/mp4',
  ...extra,
})

const text = (fontFamily: string, value = 'Quarterly results') => ({
  id: 'txt',
  type: 'text',
  ...box,
  text: value,
  role: 'body',
  fontFamily,
  fontSize: 24,
  fontWeight: 400,
  italic: false,
  underline: false,
  strike: false,
  align: 'left',
  lineHeight: 1.2,
  letterSpacing: 0,
  color: '#111111',
})

const doc = (elements: unknown[], kind?: string) => ({
  schema: 6,
  name: 'Elements',
  width: 1920,
  height: 1080,
  ...(kind ? { kind } : {}),
  pages: [{ id: 'p1', background: '#ffffff', elements }],
})

const errorsOf = (d: unknown) => validateDocument(d, cat).errors

describe('validator: slide-step links', () => {
  const title = { ...text('Inter'), id: 'title', role: 'title' }
  const button = { ...text('Inter', 'Continue'), id: 'continue', y: 400, role: 'cta' }
  const labels = { name: 'Slide steps', tags: ['a', 'b', 'c'] }
  const scheme = {
    ground: '#ffffff',
    surface: '#ffffff',
    text: '#111111',
    muted: '#111111',
    primary: '#111111',
    accent: '#111111',
    accent2: '#111111',
    line: '#111111',
  }

  const check = (category: string, link: Record<string, unknown>) => {
    const id = `${category}-slide-steps`
    return validateTemplate(
      {
        id,
        ...labels,
        created: '2026-10-08T14:03:22Z',
        category,
        uses: [],
        // the size its category has (a category checks its size, Sizes by category)
        ...sizeOf(category),
        palette: ['#ffffff', '#111111'],
        i18n: { zh: labels, fr: labels },
        ...(category === 'website' || category === 'mobile-app'
          ? {
              colorScheme: {
                light: scheme,
                dark: { ...scheme, ground: '#111111', text: '#ffffff' },
              },
            }
          : {}),
        pages: [
          { id: 'p1', background: '#ffffff', elements: [title, { ...button, link }] },
          { id: 'p2', background: '#ffffff', elements: [title, button] },
        ],
      },
      `${id}.json`,
      cat,
    )
  }

  it("a deck template's element may link to the first, last, next or previous slide", () => {
    for (const show of ['first', 'last', 'next', 'previous'])
      expect(check('presentation', { show }), show).toEqual([])
  })

  it('a slide step on a website or an app template is refused', () => {
    const error = ['page0#continue: only decks may use a slide-step link']
    for (const category of [
      'website',
      'mobile-app',
      'poster',
      'video',
      'mobile-video',
      'social-story',
    ])
      expect(check(category, { show: 'next' }), category).toEqual(error)
  })

  it('a slide step with another step name or another key is refused', () => {
    for (const show of ['forward', 1, null])
      expect(check('presentation', { show }), String(show)).toEqual([
        'page0#continue: link show must be one of first, last, next, previous',
      ])
    for (const extra of [
      { page: 'p2' },
      { url: 'https://example.com' },
      { element: 'title' },
      { transition: { effect: 'fade' } },
      { label: 'Continue' },
    ])
      expect(check('presentation', { show: 'next', ...extra }), JSON.stringify(extra)).toEqual([
        'page0#continue: a slide-step link must contain only show',
      ])
  })

  it("the validator's slide steps are the editor's SLIDE_STEPS", () => {
    expect(rules.SLIDE_STEPS).toEqual(SLIDE_STEPS)
  })
})

describe('validator: table, chart and media elements', () => {
  it('a deck with a table, a chart and a video passes design_check', () => {
    expect(validateDocument(doc([table(), chart(), media()], 'deck'), cat)).toEqual({
      errors: [],
      warnings: [],
    })
    expect(validateDocument(doc([media({ kind: 'audio', src: 'blob:x' })]), cat)).toEqual({
      errors: [],
      warnings: [],
    })
  })

  it('reports a broken table, chart or media element', () => {
    const rows = [{ height: 100, cells: [{ text: 'A' }] }]
    expect(errorsOf(doc([table({ rows })])).join()).toMatch(/one cell per column/)
    expect(errorsOf(doc([table({ columns: [] })])).join()).toMatch(/columns/)
    expect(errorsOf(doc([table({ borderColor: 'nope' })])).join()).toMatch(/invalid color/)
    const border = { color: '#000000', width: 2, strokeDash: 'dash' }
    const bareDash = [
      { height: 100, cells: [{ text: 'A', borders: { top: border } }, { text: 'B' }] },
    ]
    expect(errorsOf(doc([table({ rows: bareDash })])).join()).toMatch(
      /cell border: strokeDash must be \{ preset, values \}/,
    )
    expect(errorsOf(doc([chart({ type: 'gantt' })])).join()).toMatch(/chart type/)
    expect(errorsOf(doc([chart({ series: [{ name: 'S' }] })])).join()).toMatch(/series/)
    expect(errorsOf(doc([media({ kind: 'film' })])).join()).toMatch(/kind/)
    expect(errorsOf(doc([media({ src: 'https://example.com/a.mp4' })])).join()).toMatch(/src/)
  })
})

describe('validator: stylepick step 2 fields', () => {
  it('the validator accepts chart style fields within their ranges', () => {
    const styled = { lineWidth: 2.5, barRadius: 0.5, gridColor: '#d9d9d9', fontSize: 18 }
    for (const marker of ['none', 'circle', 'square', 'diamond'])
      expect(errorsOf(doc([chart({ ...styled, marker })])), marker).toEqual([])
    const bad = (extra: Record<string, unknown>) => errorsOf(doc([chart(extra)])).join()
    expect(bad({ lineWidth: 0 })).toMatch(/lineWidth/)
    expect(bad({ lineWidth: 30 })).toMatch(/lineWidth/)
    expect(bad({ barRadius: 0.6 })).toMatch(/barRadius/)
    expect(bad({ barRadius: -0.1 })).toMatch(/barRadius/)
    expect(bad({ fontSize: 4 })).toMatch(/fontSize/)
    expect(bad({ fontSize: '18' })).toMatch(/fontSize/)
    expect(bad({ gridColor: 'nope' })).toMatch(/invalid color/)
    expect(bad({ marker: 'star' })).toMatch(/marker/)
  })

  it('the validator accepts icon libraries, weights, accents and viewBoxes', () => {
    const icon = (extra: Record<string, unknown> = {}) =>
      picture({
        role: 'icon',
        src: 'data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E',
        generated: {
          kind: 'icon',
          name: 'acorn',
          markup: '<g fill="currentColor" stroke="none"><path d="M0 0"/></g>',
          color: '#111111',
          strokeWidth: 2,
          ...extra,
        },
      })
    expect(errorsOf(doc([icon()]))).toEqual([])
    expect(
      errorsOf(
        doc([
          icon({
            library: 'phosphor',
            weight: 'duotone',
            accent: '#ff8800',
            viewBox: '0 0 256 256',
          }),
        ]),
      ),
    ).toEqual([])
    const bad = (extra: Record<string, unknown>) => errorsOf(doc([icon(extra)])).join()
    expect(bad({ library: 'feather' })).toMatch(/library/)
    expect(bad({ weight: 'heavy' })).toMatch(/weight/)
    expect(bad({ accent: 'nope' })).toMatch(/invalid color/)
    expect(bad({ viewBox: '0 0 24' })).toMatch(/viewBox/)
    expect(bad({ color: 'nope' })).toMatch(/invalid color/)
  })
})

const picture = (extra: Record<string, unknown> = {}) => ({
  id: 'pic',
  type: 'image',
  ...box,
  src: 'data:image/png;base64,AA',
  role: 'picture',
  radius: 0,
  cropX: 0.5,
  cropY: 0.5,
  cropScale: 1,
  flipH: false,
  flipV: false,
  filters: {
    brightness: 100,
    contrast: 100,
    saturate: 100,
    blur: 0,
    grayscale: 0,
    sepia: 0,
    hueRotate: 0,
  },
  ...extra,
})

describe('validator: pictures cut to a shape', () => {
  it('the validator accepts a mask only on a picture and only as a library shape', () => {
    for (const mask of ['blob-1', 'arch', 'heart', 'squircle'])
      expect(errorsOf(doc([picture({ mask })])), mask).toEqual([])
    expect(errorsOf(doc([picture({ mask: 'blobby' })])).join()).toMatch(/unknown mask "blobby"/)
    expect(errorsOf(doc([picture({ mask: 7 })])).join()).toMatch(/unknown mask/)
    // a shape group's id is not a shape
    expect(errorsOf(doc([picture({ mask: 'organic' })])).join()).toMatch(/unknown mask "organic"/)
    const shape = {
      id: 's',
      type: 'shape',
      ...box,
      shapeId: 'rect',
      fill: '#000000',
      strokeWidth: 0,
    }
    expect(errorsOf(doc([{ ...shape, mask: 'blob-1' }])).join()).toMatch(
      /mask is for pictures only/,
    )
  })

  it('the validator rejects radius on a shape and points to rounded-rect', () => {
    const shape = {
      id: 's',
      type: 'shape',
      ...box,
      shapeId: 'rect',
      fill: '#000000',
      strokeWidth: 0,
    }
    for (const radius of [0, 24, 'circle'])
      expect(errorsOf(doc([{ ...shape, radius }])).join(), String(radius)).toMatch(
        /radius is for pictures.*shapeId "rounded-rect"/,
      )
    expect(errorsOf(doc([{ ...text('Inter'), radius: 8 }])).join()).toMatch(
      /radius is for pictures/,
    )
    expect(errorsOf(doc([picture({ radius: 24 })]))).toEqual([])
    expect(errorsOf(doc([picture({ radius: 'circle' })]))).toEqual([])
  })
})

describe('validator: fonts that are not GladOffice fonts', () => {
  it('a design may use a device font with a warning; a template may not', () => {
    for (const kind of ['deck', 'design', 'site', 'app', undefined]) {
      const saved = doc([text('Segoe UI', '季度业绩'), table({ fontFamily: 'Calibri' })], kind)
      expect(errorsOf(saved), String(kind)).toEqual([])
      const warnings = validateDocument(saved, cat).warnings
      expect(warnings.map((w: { code: string }) => w.code)).toEqual(['font', 'font'])
      expect(warnings.map((w: { message: string }) => w.message).join('\n')).toMatch(
        /"Segoe UI" is not a GladOffice font[\s\S]*"Calibri" is not a GladOffice font/,
      )
    }
    const template = {
      id: 'poster-device-font',
      created: '2026-10-08T14:03:22Z',
      uses: [],
      name: 'Device font',
      category: 'poster',
      tags: ['a', 'b', 'c'],
      width: 1920,
      height: 1080,
      palette: ['#000000', '#ffffff', '#111111'],
      i18n: {
        zh: { name: '设备字体', tags: ['一', '二', '三'] },
        fr: { name: 'Police', tags: ['a', 'b', 'c'] },
      },
      pages: [
        {
          id: 'p1',
          background: '#ffffff',
          elements: [text('Segoe UI'), { ...text('Inter'), id: 'txt2', y: 400 }],
        },
      ],
    }
    const errors = validateTemplate(template, 'poster-device-font.json', cat)
    expect(errors.join('\n')).toMatch(/unknown font "Segoe UI"/)
    expect(
      validateTemplate(
        {
          ...template,
          pages: [
            {
              ...template.pages[0],
              elements: [
                { ...text('Inter'), id: 'txt1' },
                { ...text('Inter'), id: 'txt2', y: 400 },
              ],
            },
          ],
        },
        'poster-device-font.json',
        cat,
      ),
    ).toEqual([])
  })

  it('template styles come from the picker vocabulary, looks from the look vocabulary', () => {
    const template = {
      id: 'poster-styles',
      created: '2026-10-08T14:03:22Z',
      uses: [],
      name: 'Styles',
      category: 'poster',
      tags: ['a', 'b', 'c'],
      width: 1080,
      height: 1350,
      palette: ['#000000', '#ffffff', '#111111'],
      i18n: {
        zh: { name: '风格', tags: ['一', '二', '三'] },
        fr: { name: 'Styles', tags: ['a', 'b', 'c'] },
      },
      pages: [
        {
          id: 'p1',
          background: '#ffffff',
          elements: [text('Inter'), { ...text('Inter'), id: 'txt2', y: 400 }],
        },
      ],
    }
    const check = (styles: unknown, looks?: unknown, c = cat) =>
      validateTemplate({ ...template, styles, looks }, 'poster-styles.json', c).join('\n')
    expect(check(['naive-doodle', 'woodcut', 'folk-art'])).toBe('')
    expect(check(['gouache'])).toMatch(/style "gouache" is spelled "gouache-flat"/)
    // an id stylepick's map sends to another style
    expect(check(['linocut'])).toMatch(/style "linocut" is spelled "woodcut"/)
    expect(check(['moody-vibes'])).toMatch(/unknown style "moody-vibes"/)
    // the look vocabulary (looks/looks.json), here with two looks
    const LOOKS = new Set(['full-bleed', 'still-life'])
    const withLooks = {
      ...cat,
      LOOKS,
      STYLES: new Set([...cat.STYLES].filter((id) => !LOOKS.has(id))),
    }
    expect(check(['woodcut'], ['full-bleed', 'still-life'], withLooks)).toBe('')
    expect(check(['full-bleed'], undefined, withLooks)).toMatch(
      /"full-bleed" is a look, not a style/,
    )
    expect(check(undefined, ['woodcut'], withLooks)).toMatch(/"woodcut" is a style, not a look/)
    expect(check(undefined, ['wobbly'], withLooks)).toMatch(/unknown look "wobbly"/)
    // the fly-through looks are derived by the index build, never written in a template
    // (docs/spec/shell.md, Looks)
    for (const id of ['fly-through-road', 'fly-through-reveal', 'fly-through-layers'])
      expect(check(undefined, [id], withLooks)).toMatch(`unknown look "${id}"`)
  })

  it('motions come from the motion vocabulary, at most two, and only in the video categories', () => {
    const known = new Set(['line-draw', 'match-cut', 'cutaway'])
    for (const category of ['video', 'mobile-video', 'social-story'])
      expect(motionProblems(['line-draw', 'match-cut'], category, known)).toEqual([])
    expect(motionProblems([], 'video', known)).toEqual([])
    expect(motionProblems(['line-draw'], 'poster', known).join()).toMatch(
      /only video, mobile-video/,
    )
    expect(motionProblems(['wobbly'], 'video', known).join()).toMatch(/unknown motion "wobbly"/)
    expect(motionProblems(['cutaway', 'cutaway'], 'video', known).join()).toMatch(/twice/)
    expect(motionProblems([...known], 'video', known).join()).toMatch(/0-2 motion ids/)
    // the gallery reads the names of looks and motions from one file, so no id is in both
    const looks = new Set((readLooks() as { id: string }[]).map((row) => row.id))
    const motions = readMotions() as { id: string; en: string; zh: string; definition: string }[]
    expect(motions.filter((m) => looks.has(m.id))).toEqual([])
    expect(new Set(motions.map((m) => m.id)).size).toBe(motions.length)
    const styles = new Map(
      (readStyles() as { id: string; en: string; zh: string }[]).map((s) => [s.id, s]),
    )
    for (const { id, en, zh } of motions.filter((m) => styles.has(m.id)))
      expect(styles.get(id)).toMatchObject({ en, zh })
    // a name without English terms is no English concept, and search would then take its words
    // together only after another language's lexicon has loaded
    const english = (readMotionNames() as Record<string, Record<string, string[]>>).en
    expect(motions.filter((m) => english[m.id].length < 2)).toEqual([])
    expect(motions.filter((m) => !m.en || !m.zh || !m.definition)).toEqual([])
  })

  it('template occasions come from the occasion vocabulary', () => {
    const template = {
      id: 'poster-occasions',
      created: '2026-10-08T14:03:22Z',
      uses: [],
      name: 'Occasions',
      category: 'poster',
      tags: ['a', 'b', 'c'],
      width: 1080,
      height: 1350,
      palette: ['#000000', '#ffffff', '#111111'],
      i18n: {
        zh: { name: '节日', tags: ['一', '二', '三'] },
        fr: { name: 'Fêtes', tags: ['a', 'b', 'c'] },
      },
      pages: [
        {
          id: 'p1',
          background: '#ffffff',
          elements: [text('Inter'), { ...text('Inter'), id: 'txt2', y: 400 }],
        },
      ],
    }
    const withOccasions = { ...cat, OCCASIONS: new Set(['christmas', 'diwali', 'pi-day']) }
    const check = (occasions: unknown) =>
      validateTemplate({ ...template, occasions }, 'poster-occasions.json', withOccasions).join(
        '\n',
      )
    expect(check(['christmas', 'diwali'])).toBe('')
    expect(check(undefined)).toBe('')
    expect(check(['xmas'])).toMatch(/unknown occasion "xmas"/)
    expect(check('christmas')).toMatch(/array of 0-5 occasion ids/)
    // a template lists at most 5 occasions (owner decision, 2026-11-23)
    const five = new Set(['christmas', 'diwali', 'pi-day', 'easter', 'halloween', 'holi'])
    const checkFive = (occasions: unknown) =>
      validateTemplate({ ...template, occasions }, 'poster-occasions.json', {
        ...cat,
        OCCASIONS: five,
      }).join('\n')
    expect(checkFive(['christmas', 'diwali', 'pi-day', 'easter', 'halloween'])).toBe('')
    expect(checkFive([...five])).toMatch(/0-5 occasion ids/)
    expect(checkFive(['christmas', 'christmas'])).toMatch(/occasion "christmas" twice/)
    // the real vocabulary knows Christmas
    expect(cat.OCCASIONS.has('christmas')).toBe(true)
  })

  it('the validator accepts an integer importance 0-100 only', () => {
    const template = {
      id: 'poster-importance',
      created: '2026-10-08T14:03:22Z',
      uses: [],
      name: 'Importance',
      category: 'poster',
      tags: ['a', 'b', 'c'],
      width: 1080,
      height: 1350,
      palette: ['#000000', '#ffffff', '#111111'],
      i18n: {
        zh: { name: '重要', tags: ['一', '二', '三'] },
        fr: { name: 'Importance', tags: ['a', 'b', 'c'] },
      },
      pages: [
        {
          id: 'p1',
          background: '#ffffff',
          elements: [text('Inter'), { ...text('Inter'), id: 'txt2', y: 400 }],
        },
      ],
    }
    const check = (importance: unknown) =>
      validateTemplate({ ...template, importance }, 'poster-importance.json', cat)
        .filter((e: string) => e.includes('importance'))
        .join('\n')
    for (const ok of [undefined, 0, 50, 100]) expect(check(ok), String(ok)).toBe('')
    for (const bad of [-1, 101, 50.5, '50', null])
      expect(check(bad), String(bad)).toMatch(/importance must be an integer 0-100/)
  })

  it('template uses come from the use vocabulary, 0-3 and required', () => {
    const template = {
      id: 'poster-uses',
      created: '2026-10-08T14:03:22Z',
      name: 'Uses',
      category: 'poster',
      tags: ['a', 'b', 'c'],
      width: 1080,
      height: 1350,
      palette: ['#000000', '#ffffff', '#111111'],
      i18n: {
        zh: { name: '用途', tags: ['一', '二', '三'] },
        fr: { name: 'Usages', tags: ['a', 'b', 'c'] },
      },
      pages: [
        {
          id: 'p1',
          background: '#ffffff',
          elements: [text('Inter'), { ...text('Inter'), id: 'txt2', y: 400 }],
        },
      ],
    }
    const withUses = { ...cat, USES: new Set(['cafe', 'bakery', 'resume', 'recipe']) }
    const check = (uses: unknown) =>
      validateTemplate({ ...template, uses }, 'poster-uses.json', withUses).join('\n')
    expect(check(['cafe', 'bakery', 'resume'])).toBe('')
    // none fits: an empty list, which must still be written
    expect(check([])).toBe('')
    expect(check(undefined)).toMatch(/uses required/)
    expect(check(['tea'])).toMatch(/unknown use "tea"/)
    expect(check(['cafe', 'cafe'])).toMatch(/repeats/)
    expect(check(['cafe', 'bakery', 'resume', 'recipe'])).toMatch(/0-3 use ids/)
    expect(check('cafe')).toMatch(/array of 0-3 use ids/)
    // the real vocabulary knows a café
    expect(cat.USES.has('cafe')).toBe(true)
  })

  it('a template without a use case is a no-uses warning', () => {
    const template = JSON.parse(
      readFileSync(new URL('../templates/card-holiday-nordic-5x7.json', import.meta.url), 'utf8'),
    )
    const notesOf = (uses: unknown) => {
      const notes: string[] = []
      const errors = validateTemplate(
        { ...template, uses },
        'card-holiday-nordic-5x7.json',
        cat,
        notes,
      )
      return { errors, notes: notes.filter((n) => n.startsWith('no-uses')) }
    }
    // every template has at least one use (owner, 2026-11-02): [] is valid but warned about
    expect(notesOf([]).notes).toHaveLength(1)
    expect(notesOf([]).errors.join('\n')).not.toMatch(/uses/)
    expect(notesOf(['holiday-greetings']).notes).toEqual([])
  })

  it('a small label beside its value is a label-size warning, never an error', () => {
    const t = (id: string, x: number, y: number, size: number, text: string, role: string) => ({
      id,
      type: 'text',
      x,
      y,
      width: 360,
      height: size * 1.4,
      rotation: 0,
      opacity: 1,
      text,
      role,
      fontFamily: 'Inter',
      fontSize: size,
      fontWeight: 400,
      italic: false,
      underline: false,
      strike: false,
      color: '#1f232d',
      align: 'left',
      lineHeight: 1.2,
      letterSpacing: 0,
    })
    const base = JSON.parse(
      readFileSync(new URL('../templates/card-holiday-nordic-5x7.json', import.meta.url), 'utf8'),
    )
    const slide = (created: string) => ({
      ...base,
      category: 'presentation',
      created,
      width: 1920,
      height: 1080,
      pages: [
        {
          id: 'p1',
          background: '#ffffff',
          elements: [0, 1].flatMap((i) => [
            t(`l${i}`, 200, 300 + i * 120, 22, ['Water', 'Days'][i], 'label'),
            t(`v${i}`, 600, 286 + i * 120, 48, ['280 mm', '78'][i], 'stat'),
          ]),
        },
      ],
    })
    const run = (created: string) => {
      const notes: string[] = []
      const errors = validateTemplate(slide(created), 'x.json', cat, notes)
      return { errors, notes: notes.filter((n) => n.startsWith('label-size')) }
    }
    const fresh = run('2026-12-05T00:00:00Z')
    expect(fresh.notes).toHaveLength(1)
    expect(fresh.notes[0]).toMatch(/2 labels at 22 px .*at least 28 px/)
    // a warning: no error mentions it; older templates are asked too
    expect(fresh.errors.join('\n')).not.toMatch(/label-size/)
    expect(run('2026-12-04T23:59:59Z').notes).toHaveLength(1)
  })

  it('a self-hosted font in a deck still has to cover the text', () => {
    expect(errorsOf(doc([text('Inter', '季度业绩')], 'deck')).join()).toMatch(/cannot render Han/)
  })

  it('a document in a GladOffice font may keep words in another script; a template may not', () => {
    // the family draws the Chinese; the Arabic digits and Thai draw in the script fallbacks
    const mixed = [
      text('Noto Sans SC', '多哈滨海路١٤号'),
      { ...text('Noto Sans SC', 'ขาว（白色）'), id: 'txt2', y: 400 },
    ]
    expect(errorsOf(doc(mixed, 'deck'))).toEqual([])
    const template = {
      id: 'poster-mixed-scripts',
      name: 'Mixed scripts',
      category: 'poster',
      tags: ['a', 'b', 'c'],
      width: 1920,
      height: 1080,
      palette: ['#000000', '#ffffff', '#111111'],
      i18n: {
        zh: { name: '混排', tags: ['一', '二', '三'] },
        fr: { name: 'Mixte', tags: ['a', 'b', 'c'] },
      },
      pages: [{ id: 'p1', background: '#ffffff', elements: mixed }],
    }
    const errors = validateTemplate(template, 'poster-mixed-scripts.json', cat).join('\n')
    expect(errors).toMatch(/cannot render Arabic/)
    expect(errors).toMatch(/cannot render Thai/)
  })
})

describe('validator: text that wraps', () => {
  const layout = (element: Record<string, unknown>) =>
    validateDocument(doc([{ ...text('Inter'), ...element }]), cat)
      .warnings.filter((w: { code: string }) => w.code === 'layout')
      .map((w: { message: string }) => w.message)

  it('a paragraph may wrap inside its box; a word wider than the box, or a fixed box too short, fails', () => {
    const paragraph = 'Agree the actual question, responsible organiser and scope. '.repeat(3)
    // 400 px wide at 24 px: several wrapped lines, which an auto-height box grows to hold
    expect(layout({ text: paragraph })).toEqual([])
    expect(layout({ text: 'Unbreakablewordthatisfarwiderthanitsbox'.repeat(2) })).toEqual([
      expect.stringMatching(/a word is wider than its box/),
    ])
    expect(layout({ text: paragraph, autoHeight: false, height: 40 })).toEqual([
      expect.stringMatching(/text likely overflows its box \(est \d+ lines/),
    ])
    // one figure a little wider than its box stays on its line
    expect(layout({ text: '4', fontSize: 800, autoHeight: false, height: 900 })).toEqual([])
    // a text that hugs its lines in auto layout grows to them, whatever its stored height
    expect(
      layout({
        text: paragraph,
        autoHeight: false,
        height: 40,
        layout: { width: 'fixed', height: 'hug' },
      }),
    ).toEqual([])
    // Chinese breaks between any two characters
    expect(layout({ text: '同意实际的问题、负责的组织者和范围。'.repeat(4) })).toEqual([])
  })

  it('Thai, Lao, Khmer and Burmese break between dictionary words, not only at spaces', () => {
    // one sentence with no spaces, as Thai is written: the browser wraps it between words
    const thai = 'ตรวจสอบข้อมูลปัจจุบันที่เกี่ยวข้องและคำแนะนำของผู้จัดก่อนวางแผน'
    expect(layout({ text: thai, width: 200 })).toEqual([])
    expect(layout({ text: 'ຂໍ້ມູນທີ່ກ່ຽວຂ້ອງແລະຄຳແນະນຳຂອງຜູ້ຈັດ', width: 200 })).toEqual([])
  })
})

describe('validator: shape fillRule and path data', () => {
  const tiny = (id: string, shape: Record<string, unknown>) => ({
    id,
    created: '2026-10-08T14:03:22Z',
    uses: [],
    name: 'Tiny shape',
    category: 'poster',
    tags: ['a', 'b', 'c'],
    width: 800,
    height: 600,
    palette: ['#ffffff', '#111111'],
    i18n: {
      zh: { name: '图形', tags: ['一', '二', '三'] },
      fr: { name: 'Forme', tags: ['a', 'b', 'c'] },
    },
    pages: [
      {
        id: 'p1',
        background: '#ffffff',
        elements: [
          text('Inter'),
          {
            id: 'sh1',
            type: 'shape',
            shapeId: 'rect',
            ...box,
            fill: '#111111',
            strokeWidth: 0,
            ...shape,
          },
        ],
      },
    ],
  })

  it('refuses a template with a fillRule the .glad schema does not allow', () => {
    const id = 'poster-fill-rule'
    expect(validateTemplate(tiny(id, { fillRule: 'evenodd' }), `${id}.json`, cat)).toEqual([])
    const errors = validateTemplate(tiny(id, { fillRule: 'nonzero' }), `${id}.json`, cat)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatch(new RegExp(`${id}.*sh1.*nonzero`))
  })

  it('refuses a template with NaN in a path', () => {
    const id = 'poster-bad-path'
    expect(validateTemplate(tiny(id, { path: 'M0 0 L100 100 Z' }), `${id}.json`, cat)).toEqual([])
    for (const path of ['M0 0 LNaN 10', 'M0 0 L10 undefined']) {
      const errors = validateTemplate(tiny(id, { path }), `${id}.json`, cat)
      expect(errors, path).toHaveLength(1)
      expect(errors[0]).toMatch(new RegExp(`${id}.*sh1.*${path}`))
    }
  })
})
