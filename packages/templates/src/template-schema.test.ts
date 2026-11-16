// SPDX-License-Identifier: MIT
/**
 * The template JSON Schema (`schema/template.json`; docs/spec/template-semantics.md, JSON
 * Schema) against the TypeScript types the templates follow and against the templates
 * themselves. The type-level checks below fail `typecheck` when a type gains or loses a
 * field the schema does not list.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import Ajv2020 from 'ajv/dist/2020'
import type {
  AudioClip,
  CanvasElement,
  CaptionCue,
  CaptionStyle,
  ColorScheme,
  DocMotion,
  Page,
  Template,
} from '../../artboard/src/types'

const here = dirname(fileURLToPath(import.meta.url))
const schema = JSON.parse(readFileSync(join(here, '..', 'schema', 'template.json'), 'utf8'))
const defs = schema.$defs

/** true when A and B are the same set of keys */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
type I18nEntry = NonNullable<Template['i18n']>[string]

// what the files carry that the types lack (artboard is not edited here): the type of
// `motion` is ArtboardDocument's DocMotion; `source` holds the source hashes
// (template-semantics.md, Translations, Source hashes)
const TEMPLATE_KEYS = [
  'id',
  'from',
  'created',
  'name',
  'category',
  'tags',
  'width',
  'height',
  'palette',
  'description',
  'author',
  'i18n',
  'lang',
  'styles',
  'looks',
  'occasions',
  'uses',
  'pages',
  'motion',
  'colorScheme',
  'audio',
  'captions',
  'film',
  'pageCount',
  'scroll',
  'photos',
  'images',
  'tr',
  'thumb',
  'artwork',
] as const
const I18N_KEYS = ['name', 'tags', 'description', 'source'] as const
const PAGE_KEYS = [
  'id',
  'background',
  'elements',
  'height',
  'name',
  'role',
  'transition',
  'transitionSound',
  'custom',
  'advanceAfter',
  'camera',
  'comments',
  'backgroundImage',
  'notes',
  'hidden',
  'layout',
  'autoLayout',
  'responsive',
] as const
const ELEMENT_KEYS = [
  'type',
  'id',
  'x',
  'y',
  'width',
  'height',
  'rotation',
  'opacity',
  'locked',
  'hidden',
  'master',
  'name',
  'link',
  'animation',
  'animations',
  'depth',
  'role',
  'section',
  'deco',
  'ornamentKind',
  'custom',
  'layout',
  'time',
  'motionBlur',
  'responsive',
  'chrome',
  'clipShape',
  'blend',
] as const
const MOTION_KEYS = ['seed', 'family', 'palette', 'version', 'policy'] as const
const SCHEME_KEYS = ['light', 'dark', 'shown', 'map'] as const
const AUDIO_KEYS = [
  'id',
  'track',
  'src',
  'name',
  'start',
  'duration',
  'offset',
  'volume',
  'fadeIn',
  'fadeOut',
  'loop',
  'piece',
  'bpm',
  'beatsPerBar',
  'pieceStart',
] as const
const CUE_KEYS = ['id', 'start', 'end', 'text'] as const
const CAPTION_STYLE_KEYS = ['font', 'size', 'color', 'background', 'position'] as const

// each list is exactly its type's keys (plus the fields the types lack, named above)
const typesMatch: [
  Same<(typeof TEMPLATE_KEYS)[number], keyof Template | 'motion'>,
  Same<(typeof I18N_KEYS)[number], keyof I18nEntry | 'source'>,
  Same<(typeof PAGE_KEYS)[number], keyof Page>,
  Same<(typeof ELEMENT_KEYS)[number], keyof CanvasElement>,
  Same<(typeof MOTION_KEYS)[number], keyof DocMotion>,
  Same<(typeof SCHEME_KEYS)[number], keyof ColorScheme>,
  Same<(typeof AUDIO_KEYS)[number], keyof AudioClip>,
  Same<(typeof CUE_KEYS)[number], keyof CaptionCue>,
  Same<(typeof CAPTION_STYLE_KEYS)[number], keyof CaptionStyle>,
] = [true, true, true, true, true, true, true, true, true]

/**
 * Templates the schema rejects today, each for a reason a fix needs a decision on (listed in
 * TODO.md). The list only shrinks: a template on it that passes fails the test.
 */
const KNOWN: Record<string, string> = {
  // `schema: 2` at the top: a field templates do not carry (the reader ignores it)
  'presentation-cairo-city-steps-g12054.json': 'schema',
  'presentation-marrakech-ala-mahl-g12056.json': 'schema',
  // `tags[9]` / `tags[10]` keys in an i18n entry: a translated tag outside `tags`
  'announcement-local1000-golden-hour-vows-g20945.json': 'i18n tags[n]',
  'youtube-local1000-tutorial-how-wabi-sabi-g20959.json': 'i18n tags[n]',
  // speaker notes as an array of lines: the reader wants a string and drops them
  'presentation-kazan-river-game-evening-g31028.json': 'notes array',
  'presentation-lowcountry-shade-notebook-g31025.json': 'notes array',
  'presentation-phuket-city-in-the-shade-g31027.json': 'notes array',
  'presentation-shanghai-three-lines-at-dusk-g31020.json': 'notes array',
  'presentation-yunnan-dialogue-with-room-g31031.json': 'notes array',
  'presentation-yunnan-three-tastes-evening-g31021.json': 'notes array',
  // a page `duration` (ms): no such page field (the page's time is `advanceAfter`)
  'video-melbourne-threshold-film-g8445.json': 'page duration',
  // a page `slug`: no such page field (the page's name names its file)
  'website-dieye-writing-house-g31420.json': 'page slug',
  'website-fold-field-g31481.json': 'page slug',
  'website-hong-song-siang-g31479.json': 'page slug',
  'website-huancheng-album-g31599.json': 'page slug',
  'website-jharokha-mitti-ghar-g31486.json': 'page slug',
  'website-liu-yiduan-anjing-g31484.json': 'page slug',
  'website-nhip-nhe-g31475.json': 'page slug',
  'website-werkweg-g31489.json': 'page slug',
}

const sorted = (keys: readonly string[]) => [...keys].sort()

describe('template JSON Schema', () => {
  it("the schema lists exactly the fields of the templates' types", () => {
    expect(typesMatch.every(Boolean)).toBe(true)
    expect(sorted(Object.keys(schema.properties))).toEqual(sorted(TEMPLATE_KEYS))
    expect(sorted(Object.keys(defs.i18nEntry.properties))).toEqual(sorted(I18N_KEYS))
    expect(sorted(Object.keys(defs.page.properties))).toEqual(sorted(PAGE_KEYS))
    expect(sorted(Object.keys(defs.element.properties))).toEqual(sorted(ELEMENT_KEYS))
    expect(sorted(Object.keys(schema.properties.motion.properties))).toEqual(sorted(MOTION_KEYS))
    expect(sorted(Object.keys(schema.properties.colorScheme.properties))).toEqual(
      sorted(SCHEME_KEYS),
    )
    expect(sorted(Object.keys(defs.audioClip.properties))).toEqual(sorted(AUDIO_KEYS))
    expect(sorted(Object.keys(defs.captionCue.properties))).toEqual(sorted(CUE_KEYS))
    expect(sorted(Object.keys(defs.captionStyle.properties))).toEqual(sorted(CAPTION_STYLE_KEYS))
  })

  it('every template in the catalogue passes the schema', () => {
    const validate = new Ajv2020({ strict: true, allowUnionTypes: true }).compile(schema)
    const dir = join(here, '..', 'templates')
    const files = readdirSync(dir).filter((f) => f.endsWith('.json'))
    expect(files.length).toBeGreaterThan(50)
    const failing: string[] = []
    for (const file of files) {
      const ok = validate(JSON.parse(readFileSync(join(dir, file), 'utf8')))
      if (ok === file in KNOWN)
        failing.push(
          `${file}: ${ok ? 'passes; take it off KNOWN' : JSON.stringify(validate.errors?.[0])}`,
        )
    }
    expect(failing).toEqual([])
    // about 13 s for 11,700 templates on an idle machine
  }, 300_000)

  it('the schema rejects what a template never carries', () => {
    const validate = new Ajv2020({ strict: true, allowUnionTypes: true }).compile(schema)
    const page = { id: 'p1', background: '#ffffff', elements: [] }
    const base = {
      id: 'poster-x',
      created: '2026-11-15T00:00:00Z',
      name: 'Poster',
      category: 'poster',
      tags: ['a', 'b', 'c'],
      uses: [],
      width: 800,
      height: 600,
      palette: ['#ffffff', '#000000'],
      i18n: { zh: { name: '海报' }, fr: { name: 'Affiche' } },
      pages: [page],
    }
    expect(validate(base), JSON.stringify(validate.errors)).toBe(true)
    for (const bad of [
      { ...base, occassions: [] },
      { ...base, pageCount: 1 },
      { ...base, uses: ['a', 'b', 'c', 'd'] },
      { ...base, created: '2026-11-15' },
      { ...base, pages: [{ ...page, custom: ['transition'] }] },
      {
        ...base,
        pages: [
          { ...page, elements: [{ type: 'blob', id: 'e', x: 0, y: 0, width: 1, height: 1 }] },
        ],
      },
      {
        ...base,
        pages: [
          { ...page, elements: [{ type: 'group', id: 'g', x: 0, y: 0, width: 1, height: 1 }] },
        ],
      },
    ])
      expect(validate(bad), JSON.stringify(bad)).toBe(false)
  })
})
