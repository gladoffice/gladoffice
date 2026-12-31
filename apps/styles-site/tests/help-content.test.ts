// SPDX-License-Identifier: Apache-2.0
// The Help site's content files (docs/spec/help-site.md, Content files, Acceptance).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { makeContent } from '../src/help/lib/content'
import { CONTENT } from '../src/help/lib/content-files'
import { questionIssues } from '../src/help/lib/questions'
import { formatIssue, repeatedSentences, validatePage, type Faq } from '../src/help/lib/schema'

/** every object in a file, with its JSON path */
function* objects(value: unknown, path = ''): Generator<[Record<string, unknown>, string]> {
  if (Array.isArray(value)) for (const [i, v] of value.entries()) yield* objects(v, `${path}[${i}]`)
  else if (value && typeof value === 'object') {
    yield [value as Record<string, unknown>, path]
    for (const [k, v] of Object.entries(value)) yield* objects(v, path ? `${path}.${k}` : k)
  }
}

// A translation has no `src`, so the English one's is left out of the comparison.
function arrayLengths(value: unknown, path = '', out: Record<string, number> = {}) {
  if (Array.isArray(value)) {
    out[path] = value.length
    for (const [i, v] of value.entries()) arrayLengths(v, `${path}[${i}]`, out)
  } else if (value && typeof value === 'object')
    for (const [k, v] of Object.entries(value))
      if (k !== 'src') arrayLengths(v, path ? `${path}.${k}` : k, out)
  return out
}

/** every array whose length is not the English one less what the translation still owes */
function structureDiffs(
  id: string,
  en: unknown,
  translations: [string, unknown][],
  owed: Record<string, number> = {},
) {
  const want = arrayLengths(en)
  return translations.flatMap(([lang, data]) => {
    const have = arrayLengths(data)
    return Object.keys({ ...want, ...have })
      .filter(
        (path) =>
          want[path] === undefined ||
          have[path] === undefined ||
          want[path] - have[path] !== (owed[path] ?? 0),
      )
      .map(
        (path) =>
          `${lang}/${id} ${path || '(page)'}: English ${want[path] ?? 'none'}, translation ${have[path] ?? 'none'}` +
          (owed[path] ? ` (owes ${owed[path]})` : ''),
      )
  })
}

// Pages whose English gained items that every translation owes to Dot: the items each array is
// short by, and nothing else. The list only shrinks: a translation that catches up fails the test
// until its entry goes.
const ENGLISH_AHEAD: Record<string, Record<string, number>> = {
  'apps/audio': { features: 2 },
  'apps/design': { features: 7 },
  'apps/doc': { features: 3, 'sections[3].paragraphs': 1 },
  'apps/image': { features: 2 },
  'apps/movie': { features: 3 },
  'apps/music': { features: 3 },
  'apps/pdf': { features: 3, 'sections[3].list': 1 },
  'apps/sheet': { features: 2, 'sections[1].list': 2 },
  'apps/site': { features: 1, 'sections[0].paragraphs': 1 },
  'apps/slides': { features: 5, 'sections[1].paragraphs': 3 },
  'apps/svg': { features: 2 },
  'apps/text': { features: 1 },
  'convert/azw3-to-pdf': { kept: 1 },
  'convert/docx-to-epub': { kept: 2 },
  'convert/docx-to-html': { kept: 1 },
  'convert/docx-to-md': { kept: 1 },
  'convert/docx-to-pdf': { kept: 1 },
  'convert/docx-to-txt': { kept: 1 },
  'convert/epub-to-pdf': { kept: 2 },
  'convert/fb2-to-pdf': { kept: 1 },
  'convert/md-to-docx': { kept: 1 },
  'convert/mobi-to-pdf': { kept: 1 },
  'formats/pdf': { 'sections[1].list': 1 },
  'formats/srt': { apps: 1, related: 1 },
  'formats/vtt': { apps: 1 },
  'guides/ai': { 'sections[2].list': 2, 'sections[6].list': 2 },
  'guides/desktop': { 'sections[1].list': 3 },
  'guides/getting-started': { 'sections[0].list': 3 },
  'guides/office-files': { 'sections[0].list': 1 },
  'guides/privacy': { 'sections[0].list': 3 },
}

describe('help content', () => {
  it("a translated page has the English page's number of sections, list items, steps and questions", () => {
    expect(
      Object.keys(ENGLISH_AHEAD).filter((id) => !CONTENT.byId.has(id)),
      'ENGLISH_AHEAD names a page that does not exist',
    ).toEqual([])
    expect(
      structureDiffs('pages.json', CONTENT.index.en, Object.entries(CONTENT.index.byLang)),
    ).toEqual([])
    expect(
      CONTENT.pages.flatMap((p) =>
        structureDiffs(p.id, p.en, Object.entries(p.byLang), ENGLISH_AHEAD[p.id]),
      ),
    ).toEqual([])
  })

  it('every help content file matches its schema', () => {
    expect(CONTENT.issues.map(formatIssue)).toEqual([])
    expect(CONTENT.pages.length).toBeGreaterThan(0)
  })

  it('every English fact names a source', () => {
    const missing: string[] = []
    for (const page of CONTENT.pages)
      for (const [o, path] of objects(page.en)) {
        // a fact: a text, an answer, a value or a section's paragraphs
        const states = ['text', 'a', 'value', 'paragraphs', 'cells', 'rows'].some((k) => k in o)
        if (!states) continue
        // a comparison's rows share its sources
        if ('cells' in o) continue
        const src = o.src
        if (
          !Array.isArray(src) ||
          !src.length ||
          src.some((s) => typeof s !== 'string' || !s.trim())
        )
          missing.push(`${page.id}: ${path || '(page)'}`)
      }
    expect(missing).toEqual([])
  })

  it('every app page follows the app page structure', () => {
    const headings = (id: string, h2s: string[]) =>
      validatePage(
        'apps',
        {
          ...CONTENT.byId.get(id)!.en,
          sections: h2s.map((h2) => ({ h2, paragraphs: ['A fact.'], src: ['x'] })),
        },
        { file: 'f', english: true },
      ).map((i) => `${i.field}: ${i.reason}`)
    expect(
      headings('apps/slides', [
        'Opening PowerPoint files',
        'Saving and exporting',
        'With other apps',
        'Browser support',
        'Limits',
      ]),
    ).toEqual([])
    expect(headings('apps/slides', ['Limits'])).toEqual([])
    // the owner's example: a fonts section of its own, and a section out of order
    expect(headings('apps/slides', ['Fonts']).join()).toContain('is not a section of an app page')
    expect(headings('apps/slides', ['Limits', 'Saving and exporting']).join()).toContain(
      'comes after',
    )
    expect(headings('apps/slides', ['Limits', 'Limits']).join()).toContain('comes after')
    // and every page does
    expect(CONTENT.issues.filter((i) => i.field.startsWith('sections')).map(formatIssue)).toEqual(
      [],
    )
  })

  it('no sentence is said twice on a page or on two app, format or guide pages', () => {
    expect(
      repeatedSentences([
        [
          'apps/a',
          {
            lead: 'The file stays on your own device. It opens fast.',
            glance: [{ label: 'X', text: 'The file stays on your own device.' }],
          },
        ],
        ['apps/b', { lead: 'Saving ends with a check that fixes what Excel would refuse.' }],
        [
          'formats/c',
          { faq: [{ q: 'Q?', a: 'Saving ends with a check that fixes what Excel would refuse.' }] },
        ],
        // short sentences, meta fields and table cells may repeat
        [
          'formats/d',
          {
            title: 'The file stays on your device.',
            lead: 'It opens fast.',
            compare: {
              rows: [
                {
                  label: 'a',
                  cells: [
                    'Every browser and program, everywhere',
                    'Every browser and program, everywhere',
                  ],
                },
              ],
            },
          },
        ],
        // a sentence on four conversion pages, outside the steps, is boilerplate
        ...['a', 'b', 'c', 'd'].map((k): [string, unknown] => [
          `convert/${k}-to-x`,
          { kept: [{ text: 'The pixel size, up to 4096 pixels on the longer side.' }] },
        ]),
        // three, or in the steps, is not
        ...['e', 'f', 'g'].map((k): [string, unknown] => [
          `convert/${k}-to-x`,
          { kept: [{ text: 'Mono stays mono and stereo stays stereo, always.' }] },
        ]),
        ...['h', 'i', 'j', 'k'].map((k): [string, unknown] => [
          `convert/${k}-to-x`,
          { steps: [{ text: 'Choose File › Save As… and pick JPEG Image (.jpg).' }] },
        ]),
      ]),
    ).toEqual([
      'apps/a: "the file stays on your own device" twice (lead, glance[0].text)',
      'apps/b, formats/c: "saving ends with a check that fixes what excel would refuse"',
      'convert/a-to-x, convert/b-to-x, convert/c-to-x, convert/d-to-x: "the pixel size, up to 4096 pixels on the longer side"',
    ])
    expect(
      repeatedSentences([
        ['pages.json', CONTENT.index.en],
        ...CONTENT.pages.map((p) => [p.id, p.en] as [string, unknown]),
      ]),
    ).toEqual([])
  })

  it('the validator names the file, the field and the reason', () => {
    const issues = validatePage(
      'convert',
      { title: 'x', faq: [{ shared: 'offline' }], extra: 1 },
      { file: 'content/en/convert/a-to-b.json', english: true },
    )
    const text = issues.map(formatIssue)
    expect(text).toContain('content/en/convert/a-to-b.json: title: must end with " | GladOffice"')
    expect(text).toContain('content/en/convert/a-to-b.json: extra: is not a field of this shape')
    // there are no shared answers (Questions)
    expect(text).toContain(
      'content/en/convert/a-to-b.json: faq[0].shared: is not a field of this shape',
    )
    expect(text.some((t) => t.includes('steps: is missing'))).toBe(true)
  })

  /** the question findings of the site with one page's questions replaced */
  const withFaq = (id: string, faq: Faq[] | undefined) => {
    const pages = CONTENT.pages.map((p) => (p.id === id ? { ...p, en: { ...p.en, faq } } : p))
    return questionIssues(pages)
      .filter((i) => i.file === `content/en/${id}.json`)
      .map((i) => `${i.field}: ${i.reason}`)
  }
  const q = (question: string, a = 'An answer about this page alone.'): Faq => ({
    q: question,
    a,
    src: ['x'],
  })
  const own = (n: number) => Array.from({ length: n }, (_, i) => q(`Own question ${i}?`))
  const reasons = (kind: string) =>
    CONTENT.issues.filter((i) => i.field.startsWith('faq') && i.reason.includes(kind))

  it('a page has any number of its own questions, or none', () => {
    // no count (owner, 2026-11-13): one question, or many, or none
    expect(withFaq('apps/text', undefined)).toEqual([])
    expect(withFaq('apps/text', own(1))).toEqual([])
    expect(withFaq('formats/epub', own(7))).toEqual([])
    // an empty list is refused by the schema: leave faq out
    const empty = validatePage(
      'apps',
      { ...CONTENT.byId.get('apps/text')!.en, faq: [] },
      { file: 'f', english: true },
    )
    expect(empty.map((i) => i.reason)).toContain('needs at least 1 item')
  })

  it('no question asks about a promise of the whole suite', () => {
    for (const ask of [
      'Does it work offline?',
      'Are my files uploaded anywhere?',
      'Do I need an account?',
      'Is it really free?',
      'Is GladOffice open source?',
      'Is my document private?',
    ])
      expect(withFaq('formats/epub', [q(ask), ...own(1)]).join(), ask).toContain(
        'promise of the whole suite',
      )
    expect(withFaq('apps/doc', [q('Can I see tracked changes from Word?'), ...own(1)])).toEqual([])
    expect(reasons('promise of the whole suite')).toEqual([])
  })

  it('no question duplicates a conversion page', () => {
    // the owner's examples (2026-11-13)
    expect(
      withFaq('apps/text', [
        q('How do I turn a Markdown file into a Word document?'),
        ...own(1),
      ]).join(),
    ).toMatch(/asks for convert\/(?:md-to-docx|docx-to-md)/)
    expect(
      withFaq('apps/text', [q('Can I make a PDF from Markdown or HTML?'), ...own(1)]).join(),
    ).toContain('asks for convert/')
    // a format page's own format counts as named
    expect(withFaq('formats/heic', [q('Can I turn it into a JPG?'), ...own(1)]).join()).toContain(
      'asks for convert/heic-to-jpg',
    )
    // on a format page, a pair without the page's format is not its concern
    expect(
      withFaq('formats/ini', [q('Can I convert an INI file to JSON or YAML?'), ...own(1)]),
    ).toEqual([])
    // an answer that sends the reader to a conversion page
    expect(
      withFaq('apps/image', [
        q('Can I share it?', 'See [HEIC to JPG](convert/heic-to-jpg).'),
        ...own(1),
      ]).join(),
    ).toContain('links to convert/heic-to-jpg')
    // a conversion page may talk about its own pair
    expect(withFaq('convert/heic-to-jpg', [q('Can I change the JPG quality?'), ...own(1)])).toEqual(
      [],
    )
    expect(reasons('conversion page')).toEqual([])
    expect(reasons('which has its own page')).toEqual([])
  })

  it("no question repeats the page's hero, glance or facts", () => {
    expect(
      withFaq('apps/text', [q('Which files can Code & Text open?'), ...own(1)]).join(),
    ).toContain('the Opens row')
    expect(withFaq('formats/epub', [q('What is an EPUB file?'), ...own(1)]).join()).toContain(
      'the lead',
    )
    expect(
      withFaq('convert/heic-to-jpg', [q('How do I convert HEIC to JPG?'), ...own(1)]).join(),
    ).toContain('the steps')
    const glance = CONTENT.byId.get('apps/text')!.en as { glance: { text: string }[] }
    expect(
      withFaq('apps/text', [q('Which languages?', glance.glance[0]!.text), ...own(1)]).join(),
    ).toContain("restates the page's hero, glance or facts")
    expect(reasons('repeats')).toEqual([])
    expect(reasons('restates')).toEqual([])
  })

  it('no conversion page repeats a boilerplate sentence', () => {
    // what would fit every page: the intro's promises and generic Save As or editor behaviour
    // (Writing rules › No boilerplate)
    const boilerplate = [
      /the conversion runs in your browser/i,
      /the new file keeps the name with the new extension/i,
      /each change can be undone/i,
      /its waveform appears in a track/i,
    ]
    const found: string[] = []
    for (const page of CONTENT.pages) {
      if (page.kind !== 'convert') continue
      const text = JSON.stringify(page.en, (k, v) => (k === 'src' ? undefined : v))
      for (const re of boilerplate) if (re.test(text)) found.push(`${page.id}: ${re.source}`)
      const steps = (page.en as { steps: { title: string; text: string }[] }).steps
      // no step of its own for opening the app: the first step opens the file
      if (
        /^Open (?:the )?[\w &]+ app$/.test(steps[0]!.title) ||
        /^Press \*\*Open [^*]+\*\* on this page\./.test(steps[0]!.text)
      )
        found.push(`${page.id}: a step only opens the app`)
    }
    expect(found).toEqual([])
  })

  it('a fact marked coming says so in words', () => {
    const page = structuredClone(CONTENT.byId.get('convert/heic-to-jpg')!.en) as unknown as {
      changes: { text: string; coming?: boolean }[]
    }
    page.changes.push({ text: 'A slider for this.', coming: true, src: ['x'] } as never)
    const issues = validatePage('convert', page, { file: 'f', english: true })
    expect(issues.map((i) => i.reason)).toContain('is marked coming but does not say "coming"')
  })

  it('a translation without sources is valid and falls back per page', () => {
    const en = CONTENT.byId.get('convert/heic-to-jpg')!.en
    const strip = (v: unknown): unknown =>
      Array.isArray(v)
        ? v.map(strip)
        : v && typeof v === 'object'
          ? Object.fromEntries(
              Object.entries(v)
                .filter(([k]) => k !== 'src')
                .map(([k, x]) => [k, strip(x)]),
            )
          : v
    const content = makeContent({
      'en/pages.json': CONTENT.index.en,
      'en/convert/heic-to-jpg.json': en,
      'en/convert/docx-to-pdf.json': CONTENT.byId.get('convert/docx-to-pdf')!.en,
      'de/convert/heic-to-jpg.json': strip(en),
    })
    expect(content.issues).toEqual([])
    expect(content.byId.get('convert/heic-to-jpg')!.translated).toEqual(['de'])
    expect(content.byId.get('convert/docx-to-pdf')!.translated).toEqual([])
  })

  it('the .gladmusic page names, in every language, the schema its format description names', () => {
    const doc = readFileSync(
      fileURLToPath(new URL('../../../docs/format/gladmusic.md', import.meta.url)),
      'utf8',
    )
    const schema = /\| Version field \| `"schema": (\d+)`/.exec(doc)?.[1]
    expect(schema).toBeTruthy()
    const page = CONTENT.byId.get('formats/gladmusic')!
    expect((page.en as { facts: { label: string }[] }).facts[4]!.label).toBe('Versions')
    const versions = [page.en, ...Object.values(page.byLang)].map(
      (data) => (data as { facts: { value: string }[] }).facts[4]!.value,
    )
    expect(versions).toHaveLength(page.translated.length + 1)
    for (const value of versions) expect(value.replace(/\D/g, ''), value).toBe(schema)
  })
})
