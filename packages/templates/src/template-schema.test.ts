// SPDX-License-Identifier: MIT
/**
 * The template JSON Schema (`schema/template.json`; docs/spec/template-semantics.md, JSON
 * Schema) against the TypeScript types the templates follow and every catalogue template.
 * The type-level checks below fail `typecheck` when a type gains or loses a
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
  FilmBloom,
  FilmSettings,
  Page,
  Template,
} from '../../artboard/src/types'

import { PANEL_COUNTS } from '../../artboard/src/fold/check'
import { FOLD_TYPES } from '../../artboard/src/types-fold'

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
  'importance',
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
  'motions',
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
  'flyThrough',
] as const
const I18N_KEYS = ['name', 'tags', 'description', 'source'] as const
const PAGE_KEYS = [
  'id',
  'background',
  'elements',
  'height',
  'name',
  'role',
  'post',
  'transition',
  'transitionSound',
  'custom',
  'fold',
  'advanceAfter',
  'camera',
  'comments',
  'backgroundImage',
  'notes',
  'hidden',
  'layout',
  'autoLayout',
  'responsive',
  'grain',
  'flyThrough',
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
  'poster',
  'locked',
  'hidden',
  'master',
  'name',
  'link',
  'animation',
  'animations',
  'depth',
  'reveal',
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
  'duck',
  'rate',
  'synth',
] as const
const CUE_KEYS = ['id', 'start', 'end', 'text', 'words'] as const
const CAPTION_STYLE_KEYS = [
  'font',
  'size',
  'color',
  'background',
  'position',
  'readColor',
  'unreadColor',
] as const
const FILM_KEYS = [
  'motionBlur',
  'shutter',
  'samples',
  'brightness',
  'contrast',
  'saturation',
  'temperature',
  'grain',
  'vignette',
  'loudness',
  'bloom',
] as const
const BLOOM_KEYS = ['threshold', 'radius', 'gain', 'keys'] as const

// each list is exactly its type's keys (plus the fields the types lack, named above)
const typesMatch: [
  Same<(typeof TEMPLATE_KEYS)[number], keyof Template | 'motion'>,
  Same<(typeof I18N_KEYS)[number], keyof I18nEntry | 'source'>,
  // a template carries no other tool's data: `extensions` is a .glad file's (design.md);
  // `generated` marks a generated standard page in memory, never stored (site/standard.ts);
  // `unknownFlyThrough` holds a fly-through of a kind this version does not know, written back as `flyThrough`;
  // `decor` records what the user's last whole style wrote (agent-editors.md, Design critic) and
  // `show` is a deck's own Set Up Slide Show settings, `timeline` a slide's own clock with pause
  // points, `hidesGraphics` PowerPoint's Hide background graphics: a document's, not a template's
  Same<
    (typeof PAGE_KEYS)[number],
    Exclude<
      keyof Page,
      | 'extensions'
      | 'generated'
      | 'unknownFlyThrough'
      | 'decor'
      | 'show'
      | 'timeline'
      | 'hidesGraphics'
    >
  >,
  Same<(typeof ELEMENT_KEYS)[number], Exclude<keyof CanvasElement, 'extensions'>>,
  Same<(typeof MOTION_KEYS)[number], keyof DocMotion>,
  Same<(typeof SCHEME_KEYS)[number], keyof ColorScheme>,
  // a template names library music by its id and never stores its score (video.md, 1, Score snapshot)
  Same<(typeof AUDIO_KEYS)[number], Exclude<keyof AudioClip, 'score'>>,
  Same<(typeof CUE_KEYS)[number], keyof CaptionCue>,
  Same<(typeof CAPTION_STYLE_KEYS)[number], keyof CaptionStyle>,
  Same<(typeof FILM_KEYS)[number], keyof FilmSettings>,
  Same<(typeof BLOOM_KEYS)[number], keyof FilmBloom>,
] = [true, true, true, true, true, true, true, true, true, true, true]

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
    const film = schema.properties.film.properties
    expect(sorted(Object.keys(film))).toEqual(sorted(FILM_KEYS))
    expect(sorted(Object.keys(film.bloom.properties))).toEqual(sorted(BLOOM_KEYS))
  })

  it('a template music clip can opt out of ducking', () => {
    const validate = new Ajv2020({ strict: true }).compile(defs.audioClip)
    const clip = { id: 'm', track: 'music', src: 'chime', name: 'Music', start: 0, duration: 500 }
    expect(validate({ ...clip, duck: false })).toBe(true)
    expect(validate({ ...clip, duck: true })).toBe(false)
  })

  it('every template in the catalogue passes the schema', () => {
    const validate = new Ajv2020({ strict: true, allowUnionTypes: true }).compile(schema)
    const dir = join(here, '..', 'templates')
    const files = readdirSync(dir).filter((f) => f.endsWith('.json'))
    expect(files.length).toBeGreaterThan(50)
    const failing: string[] = []
    for (const file of files) {
      const ok = validate(JSON.parse(readFileSync(join(dir, file), 'utf8')))
      if (!ok) failing.push(`${file}: ${JSON.stringify(validate.errors?.[0])}`)
    }
    expect(failing).toEqual([])
    // about 13 s for 11,700 templates on an idle machine
  }, 300_000)

  it('a fold takes as many panels as its type has', () => {
    const validate = new Ajv2020({ strict: true }).compile(defs.page.properties.fold)
    for (const type of FOLD_TYPES) {
      const [min, max] = PANEL_COUNTS[type]
      const takes = (count: number) => validate({ type, panels: Array(count).fill(1) })
      expect([min - 1, min, max, max + 1].map(takes), type).toEqual([false, true, true, false])
      expect(validate({ type }), type).toBe(true)
    }
  })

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
