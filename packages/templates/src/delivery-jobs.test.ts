// SPDX-License-Identifier: MIT
// The model jobs of a template delivery (IMPORT.md, Model work): shards, evidence, output
// checks and edits that keep each template file's own formatting.
import { describe, expect, it } from 'vitest'
import {
  checkDeco,
  checkLexicon,
  checkRoles,
  checkStylesLooks,
  checkTagsEn,
  checkTagsI18n,
  completePaletteText,
  guardedEdit,
  promptLines,
  setMember,
  samplePages,
  setRole,
  shards,
  sheetPlan,
  styleEvidence,
  subjectOf,
  tagsEnInput,
} from '../tools/delivery/jobs-core.mjs'

const template = {
  id: 'poster-test-g1',
  name: 'Test Poster',
  category: 'poster',
  author: 'GPT 6 Astra xhigh',
  tags: ['poster', 'blue'],
  width: 1000,
  height: 1000,
  palette: ['#112233'],
  description: 'A test.',
  i18n: {
    zh: { name: '测试海报', tags: ['海报'] },
    fr: { name: 'Affiche test', tags: ['affiche'] },
  },
  pages: [
    {
      id: 'p1',
      elements: [
        { id: 'bg', type: 'image', x: 0, y: 0, width: 1000, height: 1000, src: 'asset:a.webp' },
        {
          id: 'pic',
          type: 'image',
          x: 10,
          y: 10,
          width: 100,
          height: 100,
          src: 'asset:b.webp',
          radius: 'circle',
          rotation: 5,
        },
        { id: 'frame', type: 'image', x: 500, y: 500, width: 200, height: 200, src: '' },
        {
          id: 'title',
          type: 'text',
          role: 'title',
          x: 0,
          y: 0,
          width: 800,
          height: 300,
          text: 'Hello',
          fontFamily: 'Inter',
          fontSize: 250,
        },
        {
          id: 'g',
          type: 'group',
          x: 100,
          y: 100,
          width: 300,
          height: 300,
          children: [
            { id: 'dot', type: 'shape', shapeId: 'circle', x: 5, y: 5, width: 10, height: 10 },
          ],
        },
      ],
    },
  ],
}

const manifest = {
  'a.webp': {
    kind: 'photo',
    method: 'native',
    generator: 'image model',
    width: 1536,
    height: 1024,
    prompt:
      'Create one original artwork. Subject: a blue ceramic bowl on linen. Composition: centred. Light: north window. Palette: #112233. Medium: medium-format editorial photograph. Mood: calm.',
  },
  'b.webp': {
    kind: 'illustration',
    method: 'code',
    generator: 'code-art',
    source: 'src/b.svg',
    width: 400,
    height: 400,
  },
}

describe('delivery model jobs', () => {
  it('cuts ids into even shards of at most the size', () => {
    const ids = Array.from({ length: 170 }, (_, i) => `t${i}`)
    const parts = shards(ids, 85)
    expect(parts.map((p) => p.length)).toEqual([85, 85])
    expect(shards(ids.slice(0, 86), 85).map((p) => p.length)).toEqual([43, 43])
    expect(shards([], 85)).toEqual([])
    expect(parts.flat()).toEqual(ids)
  })

  it('reads the subject and the labelled lines of a prompt', () => {
    expect(subjectOf(manifest['a.webp'].prompt)).toBe('a blue ceramic bowl on linen.')
    const lines = promptLines(manifest['a.webp'].prompt)
    expect(lines).toContain('Medium: medium-format editorial photograph.')
    expect(lines).not.toContain('Palette')
  })

  it('gathers the style evidence of a template', () => {
    const e = styleEvidence(template, {
      manifest,
      families: { Inter: { category: 'sans' } },
      source: () => '<svg><!-- a round emblem --><circle/><circle/><path/></svg>',
    })
    expect(Object.keys(e)).toEqual([
      'id',
      'name',
      'category',
      'size',
      'pages',
      'description',
      'tags',
      'i18nNames',
      'palette',
      'fonts',
      'largestTextToShortSide',
      'elements',
      'pictures',
      'assets',
    ])
    expect(e.fonts).toEqual(['Inter [sans] max 250px, 5 chars'])
    expect(e.largestTextToShortSide).toBe(0.25)
    expect(e.elements).toMatchObject({ text: 1, shape: 1, group: 1, topShapes: ['circle×1'] })
    expect(e.pictures).toMatchObject({
      assets: 2,
      placeholders: 1,
      fullBleed: 1,
      circle: 1,
      small: 1,
      rotated: 1,
    })
    expect(e.assets[0]).toMatchObject({
      file: 'a.webp',
      kind: 'photo',
      areaOnPage: '100%',
      uses: 1,
    })
    expect(e.assets[0].prompt).toContain('Subject: a blue ceramic bowl')
    expect(e.assets[1].codeArt).toContain('a round emblem')
    expect(e.assets[1].codeArt).toContain('circle×2')
  })

  it('marks templates whose language is unknown in the tag input', () => {
    const input = tagsEnInput(template, { manifest, styleName: () => undefined, und: true })
    expect(input.detectedLang).toBe('und')
    expect(input.text).toBe('Hello')
    expect(input.pictures?.[0]).toMatchObject({
      kind: 'photo',
      subject: 'a blue ceramic bowl on linen.',
    })
  })

  it('renders the first, middle and last page and places six templates per contact sheet', () => {
    expect(samplePages(1)).toEqual([0])
    expect(samplePages(2)).toEqual([0, 1])
    expect(samplePages(6)).toEqual([0, 3, 5])
    const plan = sheetPlan(
      Array.from({ length: 7 }, (_, i) => ({ id: `t${i}`, pages: [{}, {}, {}] })),
    )
    expect(plan[0]).toEqual({
      id: 't0',
      pages: 3,
      renders: ['render/t0/p1.jpg', 'render/t0/p2.jpg', 'render/t0/p3.jpg'],
      sheet: 'sheets/sheet-01.jpg',
      cell: 1,
    })
    expect(plan[6]).toMatchObject({ sheet: 'sheets/sheet-02.jpg', cell: 1 })
  })

  it('accepts picker styles and looks apart, at most three styles, two looks and one layout look', () => {
    const vocab = {
      styles: new Map([
        ['watercolor', 'painting'],
        ['woodcut', 'print'],
      ]),
      looks: new Map([
        ['full-bleed', 'layout'],
        ['split-layout', 'layout'],
        ['still-life', 'visual'],
      ]),
      aliases: { aquarelle: 'watercolor', linocut: 'woodcut' },
    }
    const ok = checkStylesLooks(
      {
        a: { styles: ['watercolor'], looks: ['full-bleed'], confidence: 'high' },
        b: { styles: ['woodcut'], looks: [] },
      },
      ['a', 'b'],
      vocab,
    )
    expect(ok.problems).toEqual([])
    expect(ok.result).toEqual({
      a: { styles: ['watercolor'], looks: ['full-bleed'] },
      b: { styles: ['woodcut'], looks: [] },
    })
    // every template gets a style; confidence is one of three words
    expect(
      checkStylesLooks({ a: { styles: [], looks: [], confidence: 'sure' } }, ['a'], vocab).problems,
    ).toEqual(['a: no style (at least 1)', 'a: confidence "sure" is not high, medium, low'])
    // old spellings are resolved, duplicates dropped
    expect(
      checkStylesLooks(
        { a: { styles: ['aquarelle', 'watercolor', 'linocut'], looks: [] } },
        ['a'],
        vocab,
      ).result.a,
    ).toEqual({ styles: ['watercolor', 'woodcut'], looks: [] })
    const bad = checkStylesLooks(
      { a: { styles: ['full-bleed', 'nope'], looks: ['full-bleed', 'split-layout', 'woodcut'] } },
      ['a', 'b'],
      vocab,
    )
    expect(bad.problems).toEqual([
      'b: missing',
      'a: "full-bleed" is a look, not a style',
      'a: unknown style "nope"',
      'a: "woodcut" is a style, not a look',
      'a: no style (at least 1)',
      'a: more than one layout look',
    ])
    expect(checkStylesLooks({ a: ['watercolor'] }, ['a'], vocab).problems).toEqual([
      'a: not { styles, looks }',
    ])
  })

  it('checks tag, lexicon, decoration and role outputs', () => {
    expect(checkTagsEn({ a: ['blue', 'Blue', 'editable', 'en'] }, ['a'])).toEqual([
      'a: duplicate "Blue"',
      'a: process word "editable"',
      'a: bare language code "en"',
    ])
    // words that look like a code are tags: AI, lo-fi, co-op, French or
    expect(checkTagsEn({ a: ['AI', 'ai', 'lo-fi', 'co-op', 'or', 'ar-SA'] }, ['a'])).toEqual([
      'a: duplicate "ai"',
      'a: bare language code "ar-SA"',
    ])
    expect(
      checkTagsEn({ a: ['x', 'y', 'z'] }, ['a'], { lang: { a: 'english' }, und: ['a'] }),
    ).toEqual(['a: lang "english" is not an ISO 639-1 code'])
    expect(
      checkTagsI18n({ a: { zh: ['海报', '蓝色', 'poster!'], fr: ['affiche', 'bleu', 'calme'] } }, [
        'a',
      ]),
    ).toEqual(['a zh: "poster!" is neither Chinese nor a Latin name'])
    // a place name stays in its own Latin spelling, accents included
    expect(
      checkTagsI18n({ a: { zh: ['海报', '蓝色', 'Čičmany'], fr: ['affiche', 'bleu', 'calme'] } }, [
        'a',
      ]),
    ).toEqual([])
    expect(checkLexicon({ blue: ['blau'], red: [] }, ['blue', 'red'])).toEqual([
      'red: needs 1-3 distinct trimmed terms',
    ])
    expect(
      checkDeco({ 'a/p1/x': 'ornament/corner', 'a/p1/y': 'accent/corner', 'a/p1/z': null }, [
        'a/p1/x',
        'a/p1/y',
        'a/p1/z',
      ]),
    ).toEqual(['a/p1/y: "accent/corner": an ornament kind only follows ornament'])
    expect(
      checkRoles([{ template: 'a', page: 'p1', element: 'e', role: 'headline' }], ['a']),
    ).toEqual(['#0: unknown role "headline"'])
  })

  it('splices styles after tags in the file’s own formatting and nothing else', () => {
    const text = '{\n  "id": "a",\n  "tags": [\n    "poster",\n    "blue"\n  ],\n  "width": 10\n}\n'
    const out = guardedEdit(
      text,
      (t) =>
        setMember(t, [], 'styles', ['watercolor', 'full-bleed'], { after: 'tags', like: 'tags' }),
      (o) => ({ id: o.id, tags: o.tags, styles: ['watercolor', 'full-bleed'], width: o.width }),
    )
    expect(out).toBe(
      '{\n  "id": "a",\n  "tags": [\n    "poster",\n    "blue"\n  ],\n  "styles": [\n    "watercolor",\n    "full-bleed"\n  ],\n  "width": 10\n}\n',
    )
    const inline = '{"id":"a","tags":["poster", "blue"],"width":10}'
    expect(setMember(inline, [], 'styles', ['x'], { after: 'tags', like: 'tags' })).toBe(
      '{"id":"a","tags":["poster", "blue"],"styles":["x"],"width":10}',
    )
  })

  it('replaces only the tag arrays and inserts lang after author', () => {
    const text =
      '{\n "id": "a",\n "author": "GPT 6 Astra xhigh",\n "tags": ["poster", "blue"],\n "i18n": {\n  "zh": {"name": "海报", "tags": ["海报"]}\n }\n}\n'
    let out = setMember(text, [], 'tags', ['poster', 'calm', 'sea'])
    out = setMember(out, ['i18n', 'zh'], 'tags', ['海报', '大海'])
    out = setMember(out, [], 'lang', 'en', { after: 'author' })
    expect(out).toBe(
      '{\n "id": "a",\n "author": "GPT 6 Astra xhigh",\n "lang": "en",\n "tags": ["poster", "calm", "sea"],\n "i18n": {\n  "zh": {"name": "海报", "tags": ["海报", "大海"]}\n }\n}\n',
    )
    expect(() =>
      guardedEdit(
        text,
        (t) => t.replace('blue', 'red'),
        (o) => o,
      ),
    ).toThrow(/more than/)
  })

  it('sets, changes and removes an element role without reformatting', () => {
    const text =
      '{"id":"t","pages":[{"id":"p1","elements":[{"id":"a","type":"text"},{"id":"g","type":"group","children":[{"id":"b","role":"footer","type":"text"}]}]}]}'
    expect(setRole(text, 'p1', 'a', 'title')).toContain('{"id":"a","role":"title","type":"text"}')
    expect(setRole(text, 1, 'b', 'list')).toContain('{"id":"b","role":"list","type":"text"}')
    expect(setRole(text, 'p1', 'b', null)).toContain('{"id":"b","type":"text"}')
    expect(() => setRole(text, 'p1', 'zz', 'title')).toThrow(/no element/)
  })
})

describe('completePaletteText (AUTHORING.md, Restylable templates rule 4)', () => {
  it('appends the missing colours to the template text, changing nothing else', () => {
    const text = `{
  "id": "x",
  "palette": ["#111111", "#222222"],
  "pages": [{ "elements": [{ "id": "a", "type": "text", "color": "#333333", "fontSize": 12.50 }] }]
}
`
    const out = completePaletteText(text)!
    expect(out).toBe(text.replace('"#222222"]', '"#222222", "#333333"]'))
    expect(completePaletteText(out)).toBeNull()
  })
})
