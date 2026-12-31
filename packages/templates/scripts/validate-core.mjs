// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
// Modified by GladOffice.
/**
 * Shared template-validation core. Used by both the CLI (scripts/validate.mjs)
 * and the per-template test suite (src/templates.test.ts) so the two can never
 * drift. `validateTemplate` returns an array of human-readable error strings
 * (empty = valid) for a single parsed template; it does NOT prefix the filename
 * (callers add their own context). `validateDocument` applies the same page and
 * element rules to a saved design (.glad), without the catalog metadata a
 * template needs (the gladoffice CLI's `design check`). The rules themselves are in
 * validate-rules.mjs (no Node APIs, shared with the browser); this module adds the
 * catalog read from the sources and the template-asset checks.
 */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { ASSET_LIMITS, checkAsset, loadAssets } from './assets-core.mjs'
import { libraryPieces } from './library-pieces.mjs'
import { forEachPictureSource } from './picture-sources.mjs'
import { forEachModelSource, libraryModelIds, modelRefId } from './model-sources.mjs'
import { readAliases, readIdMap, readLooks, readMotions, readStyles } from './style-names.mjs'
import { readOccasions } from './occasion-names.mjs'
import { readUses } from './use-names.mjs'
import { paletteGaps } from '../tools/import-delivery-core.mjs'
import { createdProblem } from '../tools/lib/created.mjs'
import { cameraProblems } from '../tools/lib/level-cameras.mjs'
import { labelSizeNotes } from './label-sizes-core.mjs'
import { claudeNameProblem } from '../../../tools/author-names.mjs'
import { FIGURE_PENDING } from '../tools/lib/figure-pending.mjs'
import {
  checkColor,
  filmProblems,
  navStateProblems,
  hoverMotionProblems,
  scaledTextProblems,
  scrollFadeProblems,
  SYSTEM_FONTS,
  validateDocument as validateDocumentRules,
  validatePages,
} from './validate-rules.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const editorSrc = join(here, '..', '..', 'artboard', 'src')

/** Load fonts, shapes and categories from the editor source + font manifest. */
export function loadCatalog() {
  const shapesSource = readFileSync(join(editorSrc, 'data', 'shapes.ts'), 'utf8')
  // shape ids, not the ids of the shape groups (`{ id: 'organic', label: … }`)
  const SHAPE_IDS = new Set(
    [...shapesSource.matchAll(/id: '([a-z0-9-]+)'(?!, label:)/g)].map((m) => m[1]),
  )
  // only self-hosted families (packages/fonts/hosted); a new family needs
  // `bun run --filter @gladoffice/templates fonts:fetch` first
  const { families } = JSON.parse(
    readFileSync(join(here, '..', '..', 'fonts', 'hosted', 'manifest.json'), 'utf8'),
  )
  const FONTS = new Set([...Object.keys(families), ...SYSTEM_FONTS])
  const FONT_SCRIPTS = new Map(Object.entries(families).map(([f, m]) => [f, new Set(m.subsets)]))
  // the hosted variable axes besides wght (docs/spec/fonts.md, Italics and variable axes)
  const FONT_AXES = new Map(Object.entries(families).map(([f, m]) => [f, m.axes ?? {}]))
  const categoriesSource = readFileSync(join(here, '..', 'src', 'categories.ts'), 'utf8')
  const CATEGORIES = new Set([...categoriesSource.matchAll(/id: '([a-z-]+)'/g)].map((m) => m[1]))
  // the picker's styles and the templates' looks (template-semantics.md, Styles and looks):
  // stylepick's vocabulary less the looks and the ids its map names another id for; old
  // spellings live in aliases.json and the map, so the error can name the right id
  const idMap = readIdMap()
  const LOOKS = new Set(readLooks().map((s) => s.id))
  const STYLE_ALIASES = { ...readAliases() }
  for (const [id, entry] of Object.entries(idMap))
    if (entry.kind === 'alias') STYLE_ALIASES[id] = entry.to
  const STYLES = new Set(
    [
      ...readStyles().map((s) => s.id),
      ...Object.keys(idMap).filter((id) => idMap[id].kind === 'style'),
    ].filter((id) => !LOOKS.has(id) && !(id in STYLE_ALIASES)),
  )
  return {
    FONTS,
    FONT_SCRIPTS,
    FONT_AXES,
    SHAPE_IDS,
    CATEGORIES,
    STYLES,
    STYLE_ALIASES,
    LOOKS,
    // how an animated template moves (template-semantics.md, Motions)
    MOTIONS: new Set(readMotions().map((m) => m.id)),
    // the days of the year a template is made for (template-semantics.md, Occasions)
    OCCASIONS: new Set(readOccasions().map((o) => o.id)),
    // what it is made for (template-semantics.md, Uses)
    USES: new Set(readUses().map((u) => u.id)),
    ASSETS: loadAssets(),
    // the pulled-up texts measured apart (tools/no-negative-text-gap.mjs)
    TEXT_GAPS_MEASURED: readTextGaps(),
    // label sets left under the floor on purpose (TASTE.md, Labels beside a value)
    LABEL_SIZES_ACCEPTED: JSON.parse(
      readFileSync(join(here, '..', 'tools', 'accepted-label-sizes.json'), 'utf8'),
    ).labels,
  }
}

function readTextGaps() {
  const file = join(here, 'text-gaps-measured.json')
  const record = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  return new Map(Object.entries(record).map(([id, keys]) => [id, new Set(keys)]))
}

/**
 * Why a template's `motions` breaks the rules (template-semantics.md, Motions): 0-2 ids of the
 * motion vocabulary (`known`), no repeats, only in the video categories.
 */
export function motionProblems(motions, category, known) {
  const errors = VIDEO_CATEGORIES.includes(category)
    ? []
    : [`motions: only ${VIDEO_CATEGORIES.join(', ')} templates carry motions`]
  if (!Array.isArray(motions) || motions.length > 2)
    return [...errors, 'motions must be an array of 0-2 motion ids']
  for (const [i, id] of motions.entries())
    if (!known?.has(id)) errors.push(`unknown motion "${id}": use an id from motions/motions.json`)
    else if (motions.indexOf(id) !== i) errors.push(`motion "${id}" twice`)
  return errors
}

/**
 * Why a template's `uses` breaks the rules (template-semantics.md, Uses): required, 0-3 ids
 * of the use vocabulary (`known`), no repeats.
 */
export function usesProblems(uses, known = new Set()) {
  const hint = 'use 0-3 ids from uses/uses.json, [] when none fits'
  if (uses === undefined) return [`uses required: ${hint}`]
  if (!Array.isArray(uses) || uses.length > 3)
    return [`uses must be an array of 0-3 use ids: ${hint}`]
  const errors = []
  if (new Set(uses).size !== uses.length) errors.push('uses repeats an id')
  for (const id of uses)
    if (!known.has(id)) errors.push(`unknown use "${id}": use an id from uses/uses.json`)
  return errors
}

/** reasoning efforts an author string may end with; `unknown` marks one to fill in later */
export const AUTHOR_EFFORTS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'unknown']

/**
 * The one author format (AUTHORING.md, File & identity): `<model> <effort>`, words separated
 * by single spaces, no commas, semicolons, brackets or hyphens; GPT models as
 * `GPT <version> <Name>` (`GPT 6 Astra xhigh`, `GPT 6.1 Sol max`); a Claude model in full,
 * `Claude <Family> <version> <effort>` (docs/spec/author-names.md). Returns why `author`
 * breaks it, or null. An `unknown` effort passes here for other makers; scripts/validate.mjs
 * warns about it.
 */
export function authorProblem(author) {
  if (/[,;()[\]{}\-_]/.test(author) || /\s{2,}|^\s|\s$/.test(author))
    return 'use "<model> <effort>" with single spaces and no punctuation, e.g. "GPT 6 Astra xhigh"'
  if (/^gpt\b/i.test(author) && !/^GPT \d+(\.\d+)? [A-Z][a-z]+ /.test(`${author} `))
    return 'write GPT models as "GPT <version> <Name>", e.g. "GPT 6.1 Sol max"'
  const claude = claudeNameProblem(author)
  if (claude) return claude
  const words = author.split(' ')
  const effort = words.at(-1)
  if (AUTHOR_EFFORTS.includes(effort)) return words.length > 1 ? null : 'name the model'
  return `end with the effort (${AUTHOR_EFFORTS.join(', ')}); write unknown and fill it in later if it cannot be found`
}

/**
 * The sizes (`<width>x<height>`, px) of the categories whose size the specs state
 * (template-semantics.md, Sizes by category). A category not here comes in many sizes and has
 * none checked.
 */
export const CATEGORY_SIZES = {
  // a deck is 16:9, or 9:16 when it is made to be read on a phone
  presentation: ['1920x1080', '1600x900', '1280x720', '1080x1920'],
  video: ['1920x1080'],
  'mobile-video': ['1080x1920'],
  'social-story': ['1080x1920'],
  'vertical-post': ['1080x1920'],
  'youtube-thumbnail': ['1280x720'],
  'mobile-app': ['390x844'],
  website: ['1440x900'],
}

/**
 * Templates already in the library that break CATEGORY_SIZES, waiting for the owner's call,
 * each with the one other size it may have.
 * Remove an id when its size or category is fixed (a test fails on one that passes).
 */
export const SIZE_PENDING = new Map([
  ['vertical-post-entre-rios-cloud-ronda-g11087', '1296x1728'],
  // websites whose height is not the first screen's 900: only `height` changes there
  ['website-courtyard-game-nights-g8576', '1440x4000'],
  ['website-parcel-three-studio-g8573', '1440x4000'],
  ['website-small-stops-nairobi-g10087', '1440x1024'],
  ['website-weather-lantern-days-g8569', '1440x4000'],
  ['website-xian-small-shop-ledger-g10091', '1440x1024'],
])

/** Whether `<width>x<height>` is one of `sizes`. */
const sizeAllowed = (sizes, width, height) => sizes.includes(`${width}x${height}`)

/** The categories whose pages scroll: a page's own `height` is any (AUTHORING.md, Websites and Mobile apps). */
const SCROLLING = new Set(['website', 'mobile-app'])

/**
 * Why a template's size is not one its category allows (template-semantics.md, Sizes by
 * category), or null: the template's own size, then each page's, whose own `height` replaces
 * the template's (the editor reads it) except in the categories that scroll.
 */
export function categorySizeProblem(t) {
  if (!Object.hasOwn(CATEGORY_SIZES, t.category)) return null
  const sizes = CATEGORY_SIZES[t.category]
  const allowed = sizes.map((s) => s.replace('x', '×')).join(', ')
  const refuse = (where, width, height) =>
    `${where}size ${width}×${height} is not one a ${t.category} template allows (${allowed}): move it to the category its size fits`
  if (!sizeAllowed(sizes, t.width, t.height)) return refuse('', t.width, t.height)
  if (SCROLLING.has(t.category)) return null
  for (const page of Array.isArray(t.pages) ? t.pages : [])
    if (!sizeAllowed(sizes, t.width, page?.height ?? t.height))
      return refuse(`page "${page?.id}": `, t.width, page?.height ?? t.height)
  return null
}

/**
 * Validate one parsed template. `fname` is the source filename (e.g.
 * `poster-x.json`) used only for the id==filename check. Returns error strings; notes
 * that never fail a template (a field its kind ignores) go into `notes` when given.
 */
/** warnings a template is not refused for: an ignored field */
const NOTE_CODES = new Set(['ignored'])

export function validateTemplate(t, fname, cat, notes = []) {
  const errors = []
  const expectedId = String(fname).replace(/\.json$/, '')
  if (t.id !== expectedId) errors.push(`id "${t.id}" must equal filename "${expectedId}"`)
  // template-semantics.md, Creation time
  const created = createdProblem(t.created)
  if (created) errors.push(created)
  // template-semantics.md, Importance and the library's order
  const importance = t.importance
  if (
    importance !== undefined &&
    !(Number.isInteger(importance) && importance >= 0 && importance <= 100)
  )
    errors.push(`importance must be an integer 0-100, not ${JSON.stringify(importance)}`)
  if (typeof t.name !== 'string' || t.name.length < 3) errors.push('name required')
  if (!cat.CATEGORIES.has(t.category)) errors.push(`unknown category "${t.category}"`)
  if (t.author !== undefined && (typeof t.author !== 'string' || t.author.length < 2))
    errors.push('author must be a non-empty string')
  else if (t.author !== undefined) {
    const problem = authorProblem(t.author)
    if (problem) errors.push(`author "${t.author}": ${problem}`)
  }
  if (!Array.isArray(t.tags) || t.tags.length < 3) errors.push('at least 3 tags required')
  if (t.styles !== undefined) {
    if (!Array.isArray(t.styles)) errors.push('styles must be an array of style ids')
    else
      for (const id of t.styles) {
        if (cat.STYLES?.has(id)) continue
        const alias = cat.STYLE_ALIASES?.[id]
        errors.push(
          cat.LOOKS?.has(id)
            ? `"${id}" is a look, not a style: put it in looks (looks/looks.json)`
            : alias
              ? `style "${id}" is spelled "${alias}" (styles/styles.json)`
              : `unknown style "${id}": use an id from styles/styles.json`,
        )
      }
  }
  if (t.looks !== undefined) {
    if (!Array.isArray(t.looks)) errors.push('looks must be an array of look ids')
    else
      for (const id of t.looks)
        if (!cat.LOOKS?.has(id))
          errors.push(
            cat.STYLES?.has(id)
              ? `"${id}" is a style, not a look: put it in styles (styles/styles.json)`
              : `unknown look "${id}": use an id from looks/looks.json`,
          )
  }
  if (t.motions !== undefined) errors.push(...motionProblems(t.motions, t.category, cat.MOTIONS))
  if (t.occasions !== undefined) {
    // 0-5 (owner decision, 2026-11-23)
    if (!Array.isArray(t.occasions) || t.occasions.length > 5)
      errors.push('occasions must be an array of 0-5 occasion ids')
    else
      for (const [i, id] of t.occasions.entries())
        if (!cat.OCCASIONS?.has(id))
          errors.push(`unknown occasion "${id}": use an id from occasions/occasions.json`)
        else if (t.occasions.indexOf(id) !== i) errors.push(`occasion "${id}" twice`)
  }
  errors.push(...usesProblems(t.uses, cat.USES))
  // every template has at least one use (owner decision, 2026-11-02); [] stays valid but is a warning
  if (Array.isArray(t.uses) && !t.uses.length)
    notes.push('no-uses: uses is empty; give it at least one id from uses/uses.json')
  if (typeof t.width !== 'number' || typeof t.height !== 'number' || t.width < 50 || t.height < 50)
    errors.push('bad dimensions')
  else if (SIZE_PENDING.get(t.id) !== `${t.width}x${t.height}`) {
    const size = categorySizeProblem(t)
    if (size) errors.push(size)
  }
  if (!Array.isArray(t.palette) || t.palette.length < 2)
    errors.push('palette of >=2 colors required')
  else {
    t.palette.forEach((c) => checkColor(errors, c, 'palette'))
    // AUTHORING.md, Restylable templates rule 4: a palette swap maps every colour
    const gaps = Array.isArray(t.pages) ? paletteGaps(t) : []
    if (gaps.length)
      errors.push(
        `palette misses ${gaps.length} colour(s) its fills, strokes or text use: ${gaps.join(', ')} (node tools/complete-palettes.mjs)`,
      )
  }
  if (typeof t.i18n !== 'object' || t.i18n === null) {
    errors.push('i18n object with zh and fr entries required')
  } else {
    for (const loc of ['zh', 'fr']) {
      const entry = t.i18n[loc]
      if (!entry) {
        errors.push(`i18n.${loc} missing`)
        continue
      }
      if (typeof entry.name !== 'string' || entry.name.length < 2)
        errors.push(`i18n.${loc}.name required`)
      if (!Array.isArray(entry.tags) || entry.tags.length < 3)
        errors.push(`i18n.${loc}.tags needs >=3 entries`)
    }
  }
  const usedAssets = new Set()
  const pages = validatePages(
    t,
    { checkAsset, ...cat },
    {
      minElements: 2,
      usedAssets,
      // every template page says what its content is (docs/spec/template-semantics.md)
      requireRoles: true,
      // translations are keyed by page and element id
      uniqueIds: true,
      // the user's own properties come from their edits, never from a template
      noCustom: true,
      // IMAGES.md, No empty frames; a video template's slots (docs/spec/video.md, 11, Slots)
      noEmptyFrames: true,
      slots: VIDEO_CATEGORIES.includes(t.category),
    },
  )
  // Templates must also pass the layout and font-quality checks.
  errors.push(
    ...navStateProblems(t),
    ...hoverMotionProblems(t),
    ...scrollFadeProblems(t),
    ...scaledTextProblems(t),
    ...pages.errors,
    ...pages.warnings.filter((w) => !NOTE_CODES.has(w.code)).map(({ message }) => message),
  )
  notes.push(...pages.warnings.filter((w) => NOTE_CODES.has(w.code)).map(({ message }) => message))
  // a label beside its value is big enough (TASTE.md, Type); a warning
  notes.push(...labelSizeNotes(t, cat.LABEL_SIZES_ACCEPTED))
  if (!Array.isArray(t.pages) || !t.pages.length) return errors
  errors.push(...colorSchemeProblems(t))
  errors.push(...shapePathProblems(t))
  errors.push(...embeddedPictureProblems(t))
  errors.push(...modelSourceProblems(t))
  errors.push(...soundProblems(t, cat))
  // cameras and scenery stay level (docs/spec/motion/checker.md, Scenery stays level)
  if (!FIGURE_PENDING.has(t.id)) errors.push(...cameraProblems(t))
  // a video template's film look (docs/spec/motion/film-post.md, 11.1)
  if (t.film !== undefined && !VIDEO_CATEGORIES.includes(t.category))
    errors.push('film: only templates of the video categories carry film settings')
  else errors.push(...filmProblems(t.film))
  errors.push(...flyThroughProblems(t))
  let assetBytes = 0
  for (const name of usedAssets) assetBytes += cat.ASSETS?.files.get(name)?.bytes ?? 0
  if (assetBytes > ASSET_LIMITS.templateBytes)
    errors.push(`template assets total ${assetBytes} bytes > ${ASSET_LIMITS.templateBytes}`)
  return errors
}

/**
 * Where a template's fly-through may be (docs/spec/fly-through.md, 4.1 and 2.7): a
 * deck's or a video's at its top level, a website's on its pages; tools/fly-through-check.ts
 * checks the fly-through itself
 */
export function flyThroughProblems(t) {
  const errors = []
  if (
    t.flyThrough !== undefined &&
    t.category !== 'presentation' &&
    !VIDEO_CATEGORIES.includes(t.category)
  )
    errors.push(
      'fly-through: only presentation and video templates carry a fly-through at the top level',
    )
  for (const page of t.pages ?? [])
    if (page?.flyThrough !== undefined && t.category !== 'website')
      errors.push(`page ${page.id}: fly-through: only website pages carry a fly-through`)
  return errors
}

const SCHEME_ROLES = ['ground', 'surface', 'text', 'muted', 'primary', 'accent', 'accent2', 'line']
const HEX = /^#[0-9a-f]{6}$/
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v)

/**
 * Both colour schemes (template-semantics.md, Light and dark): a website or app template
 * stores `colorScheme` with its two sets and the other set's colour map, written by
 * `tools/store-schemes.ts`; any template that has one has it well formed (every role of both
 * sets and every map colour lowercase `#rrggbb`, map keys the template's own page and element
 * ids, kinds `text`, `fill` and `panel`). Whether the map is fresh is the tool's `--check`.
 */
export function colorSchemeProblems(t) {
  const cs = t.colorScheme
  const fix = `bun tools/store-schemes.ts ${t.id}`
  if (cs === undefined)
    return t.category === 'website' || t.category === 'mobile-app'
      ? [`colorScheme missing: website and app templates store both colour schemes (${fix})`]
      : []
  if (!isObject(cs)) return [`colorScheme must be an object (${fix})`]
  const out = []
  for (const key of Object.keys(cs))
    if (!['light', 'dark', 'shown', 'map'].includes(key))
      out.push(`colorScheme.${key} is not a field`)
  for (const set of ['light', 'dark']) {
    const roles = cs[set]
    if (!isObject(roles)) {
      out.push(`colorScheme.${set} must give the eight roles`)
      continue
    }
    for (const r of SCHEME_ROLES)
      if (typeof roles[r] !== 'string' || !HEX.test(roles[r]))
        out.push(`colorScheme.${set}.${r} must be a lowercase #rrggbb`)
    for (const r of Object.keys(roles))
      if (!SCHEME_ROLES.includes(r)) out.push(`colorScheme.${set}.${r} is not a role`)
  }
  if (cs.shown !== undefined && cs.shown !== 'dark')
    out.push('colorScheme.shown is "dark" or absent (light)')
  if (cs.map !== undefined) {
    if (!isObject(cs.map)) out.push(`colorScheme.map must be an object (${fix})`)
    else
      for (const [pageId, els] of Object.entries(cs.map)) {
        const page = t.pages.find((p) => p.id === pageId)
        if (!page) {
          out.push(`colorScheme.map: no page "${pageId}" (${fix})`)
          continue
        }
        const ids = new Set([''])
        const walk = (list) => {
          for (const el of list ?? []) {
            ids.add(el.id)
            if (el.type === 'group') walk(el.children)
          }
        }
        walk(page.elements)
        if (!isObject(els)) {
          out.push(`colorScheme.map.${pageId} must be an object`)
          continue
        }
        for (const [id, kinds] of Object.entries(els)) {
          const at = `colorScheme.map.${pageId}["${id}"]`
          if (!ids.has(id)) out.push(`${at}: no such element (${fix})`)
          if (!isObject(kinds) || !Object.keys(kinds).length) {
            out.push(`${at} must give colours by kind`)
            continue
          }
          for (const [kind, pairs] of Object.entries(kinds)) {
            if (!['text', 'fill', 'panel'].includes(kind)) out.push(`${at}.${kind} is not a kind`)
            else if (!isObject(pairs) || !Object.keys(pairs).length)
              out.push(`${at}.${kind} must map colours`)
            else
              for (const [a, b] of Object.entries(pairs))
                if (!HEX.test(a) || typeof b !== 'string' || !HEX.test(b))
                  out.push(`${at}.${kind}: "${a}" → "${b}" is not lowercase #rrggbb to #rrggbb`)
          }
        }
      }
  }
  return out
}

/** the gallery categories whose templates open as videos (docs/spec/video.md, 1, Templates) */
export const VIDEO_CATEGORIES = ['video', 'mobile-video', 'social-story']
const TRACKS = ['music', 'sfx', 'voice']
/** no product limit on clips; this only stops a corrupt file (video.md, 1, Audio tracks) */
const CLIP_GUARD = 10_000
/** a recorded sound file in src: templates never carry one (owner decision, 2026-11-25) */
const RECORDED = /^asset:.*\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|webm)$/i
const RECIPES = ['tone', 'noise', 'pluck', 'bell', 'impact', 'tick']

/**
 * A synthesized sound's shape (`AudioClip.synth`): the recipe, `params` an object, `seed` a
 * whole number ≥ 0, `gainDb` -60 to 12, `pan` -1 to 1. Each parameter's own range is checked
 * by the catalogue test against music-core's recipe checks (`every synthesized effect of a
 * template is a valid recipe`).
 */
function synthProblems(synth) {
  if (!isObject(synth)) return ['a synth object']
  const bad = []
  if (!RECIPES.includes(synth.recipe)) bad.push(`a recipe of ${RECIPES.join(', ')}`)
  if (synth.params !== undefined && !isObject(synth.params)) bad.push('params an object')
  if (!(Number.isInteger(synth.seed) && synth.seed >= 0)) bad.push('seed a whole number ≥ 0')
  if (!(finite(synth.gainDb) && synth.gainDb >= -60 && synth.gainDb <= 12))
    bad.push('gainDb -60 to 12')
  if (synth.pan !== undefined && !(finite(synth.pan) && synth.pan >= -1 && synth.pan <= 1))
    bad.push('pan -1 to 1')
  return bad
}
const finite = (v) => typeof v === 'number' && Number.isFinite(v)
const nonNegative = (v) => finite(v) && v >= 0

/** the built-in sounds' ids (`@gladoffice/music-core/sfx-ids`) and the music library's pieces */
function soundCatalog() {
  const root = join(here, '..', '..')
  const ids = readFileSync(join(root, 'music-core', 'src', 'sfx', 'groups.ts'), 'utf8')
  const catalog = join(root, 'music-library', 'library', 'catalog.json')
  return {
    SFX: new Set([...ids.matchAll(/^ {4}'([a-z0-9-]+)',$/gm)].map((m) => m[1])),
    PIECES: existsSync(catalog) ? new Set(libraryPieces(catalog).map((p) => p.id)) : null,
  }
}
let sounds = null

/**
 * A video template's sound and captions (template-semantics.md, Sound and captions): only on
 * the video categories; clips by a built-in sound's id, a library piece's id (`src` "") or a
 * synthesized recipe on the sfx lane (`synth`, `src` ""), never recorded audio, bytes or an
 * address; cues in order, not overlapping, at least 200 ms long.
 */
export function soundProblems(t, cat = {}) {
  const out = []
  if (t.audio === undefined && t.captions === undefined) return out
  if (!VIDEO_CATEGORIES.includes(t.category)) {
    for (const key of ['audio', 'captions'])
      if (t[key] !== undefined)
        out.push(`${key}: only templates of the video categories carry sound and captions`)
    return out
  }
  const fonts = cat.FONTS
  sounds ??= soundCatalog()
  if (t.audio !== undefined) {
    if (!Array.isArray(t.audio) || t.audio.length > CLIP_GUARD)
      out.push(
        `audio must be an array (at most ${CLIP_GUARD} clips, a guard against corrupt files)`,
      )
    else {
      const ids = new Set()
      t.audio.forEach((c, i) => {
        const at = `audio[${i}]${isObject(c) && typeof c.id === 'string' ? ` "${c.id}"` : ''}`
        if (!isObject(c)) return void out.push(`${at} must be an object`)
        const bad = []
        if (typeof c.id !== 'string' || !c.id || ids.has(c.id)) bad.push('a unique id')
        ids.add(c.id)
        if (!TRACKS.includes(c.track)) bad.push('track music, sfx or voice')
        if (typeof c.name !== 'string') bad.push('a name')
        if (!nonNegative(c.start)) bad.push('start ≥ 0')
        if (!(finite(c.duration) && c.duration > 0)) bad.push('duration > 0')
        for (const k of ['offset', 'fadeIn', 'fadeOut'])
          if (c[k] !== undefined && !nonNegative(c[k])) bad.push(`${k} ≥ 0`)
        if (c.volume !== undefined && !(finite(c.volume) && c.volume >= 0 && c.volume <= 1))
          bad.push('volume 0 to 1')
        if (c.loop !== undefined && typeof c.loop !== 'boolean') bad.push('loop true or false')
        if (typeof c.src === 'string' && RECORDED.test(c.src))
          bad.push('no recorded audio (music is a library piece, effects synthesized or built in)')
        else if (c.synth !== undefined) {
          if (c.track !== 'sfx') bad.push('track sfx for a synthesized sound')
          if (c.src !== '') bad.push('src "" with a synth')
          if (c.piece !== undefined) bad.push('no piece with a synth')
          bad.push(...synthProblems(c.synth))
        } else if (c.piece !== undefined) {
          if (c.src !== '') bad.push('src "" with a piece (no bytes: the piece is rendered on use)')
          if (typeof c.piece !== 'string' || (sounds.PIECES && !sounds.PIECES.has(c.piece)))
            bad.push(`a music library piece id (unknown "${c.piece}")`)
        } else if (!sounds.SFX.has(c.src))
          bad.push(
            typeof c.src === 'string' && /^(data|asset|https?|blob):/i.test(c.src)
              ? 'a built-in sound id or a piece, never bytes or an address in src'
              : `a built-in sound id in src (unknown "${c.src}")`,
          )
        if (bad.length) out.push(`${at} needs ${bad.join(', ')}`)
      })
    }
  }
  const cap = t.captions
  if (cap !== undefined) {
    if (!isObject(cap) || !Array.isArray(cap.cues)) out.push('captions must be { cues, style? }')
    else {
      const ids = new Set()
      let last = -Infinity
      cap.cues.forEach((c, i) => {
        const at = `captions.cues[${i}]`
        if (
          !isObject(c) ||
          typeof c.id !== 'string' ||
          !c.id ||
          ids.has(c.id) ||
          !nonNegative(c.start) ||
          !finite(c.end) ||
          c.end - c.start < 200 ||
          typeof c.text !== 'string' ||
          [...c.text].length > 500
        )
          out.push(
            `${at} needs a unique id, start ≥ 0, end at least 200 ms later and text of at most 500 characters`,
          )
        else if (c.start < last) out.push(`${at} starts before the cue before it ends`)
        if (isObject(c)) {
          ids.add(c.id)
          if (finite(c.end)) last = Math.max(last, c.end)
        }
      })
      const st = cap.style
      if (st !== undefined) {
        const bad = []
        if (!isObject(st)) bad.push('an object')
        else {
          for (const k of Object.keys(st))
            if (!['font', 'size', 'color', 'background', 'position'].includes(k))
              bad.push(`no ${k}`)
          if (
            st.font !== undefined &&
            !(typeof st.font === 'string' && (!fonts || fonts.has(st.font)))
          )
            bad.push('a hosted font')
          if (st.size !== undefined && !(finite(st.size) && st.size >= 0.02 && st.size <= 0.12))
            bad.push('size 0.02 to 0.12')
          if (st.color !== undefined && !HEX.test(String(st.color).toLowerCase()))
            bad.push('color #rrggbb')
          if (st.background !== undefined && !['plate', 'outline', 'none'].includes(st.background))
            bad.push('background plate, outline or none')
          if (st.position !== undefined && !['bottom', 'top'].includes(st.position))
            bad.push('position bottom or top')
        }
        if (bad.length) out.push(`captions.style needs ${bad.join(', ')}`)
      }
    }
  }
  return out
}

/**
 * A template ships its pictures as `asset:<file>` (IMAGES.md, Embedded pictures): a data URL
 * in a picture source is allowed only below `ASSET_LIMITS.embeddedChars` characters (a small
 * icon or tile drawn in place).
 */
export function embeddedPictureProblems(t) {
  const out = []
  forEachPictureSource(t, ({ field, holder, page, element }) => {
    if (holder.src.startsWith('data:') && holder.src.length >= ASSET_LIMITS.embeddedChars)
      out.push(
        `page ${page}${element?.id ? ` element "${element.id}"` : ''} ${field}: embedded picture of ${holder.src.length} characters (limit ${ASSET_LIMITS.embeddedChars}); ship it as asset:<file> (node tools/images/extract-embedded.mjs ${t.id})`,
      )
  })
  return out
}

/**
 * A template names its 3D models as `model:<library id>` (docs/spec/fly-through.md, 4.1,
 * Library models in templates): never an embedded GLB, never an id the library does not have
 */
export function modelSourceProblems(t) {
  const out = []
  forEachModelSource(t, ({ field, holder, page }) => {
    const what = { flyThrough: 'model fly-through', object: 'space object', element: '3D model' }[
      field
    ]
    const where = `${page === undefined ? '' : `page ${page} `}${what}`
    const id = modelRefId(holder.src)
    if (id === undefined)
      out.push(
        `${where}: embedded 3D model of ${holder.src.length} characters; name a library model as model:<id> (node tools/models-to-library.mjs ${t.id})`,
      )
    else if (!libraryModelIds().has(id))
      out.push(`${where}: model:${id} is not in the 3D model library`)
  })
  return out
}

/** What path data never holds, such as the letters of NaN. */
const NOT_PATH = /[^MLHVCSQTAZE\d\s,.+-]/i

function shapePathProblems(t) {
  const out = []
  const walk = (els, page) => {
    for (const el of els ?? []) {
      const at = `${t.id} page ${page} element "${el.id}"`
      if (el.fillRule !== undefined && el.fillRule !== 'evenodd')
        out.push(`${at}: fillRule must be "evenodd", not ${JSON.stringify(el.fillRule)}`)
      if (NOT_PATH.test(el.path ?? ''))
        out.push(`${at}: path has invalid data ${JSON.stringify(el.path)}`)
      if (el.type === 'group') walk(el.children, page)
    }
  }
  for (const [i, page] of t.pages.entries()) walk(page.elements, i)
  return out
}

/** Validate one saved design document (.glad content), separating errors from warnings. */
export function validateDocument(doc, cat) {
  return validateDocumentRules(doc, { checkAsset, ...cat })
}
