// SPDX-License-Identifier: Apache-2.0
// The Help site's page data (docs/spec/help-site.md, Content files): the shapes of
// the JSON files and a validator whose messages name the file, the field and the reason.

/** A text field: plain text with `**bold**`, `` `code` `` and `[label](target)` (lib/text.ts). */
export type T = string

export interface Meta {
  /** <title>, 50–65 characters, ends with " | GladOffice" */
  title: string
  /** meta description, 120–160 characters */
  description: string
  h1: string
  /** one or two sentences under the h1 */
  lead: T
}
export interface Fact {
  text: T
  src: string[]
  coming?: boolean
}
/** a question with an answer of this page's own (Questions, lib/questions.ts) */
export interface Faq {
  q: string
  a: T
  src: string[]
}
export interface Section {
  h2: string
  paragraphs?: T[]
  list?: Fact[]
  src?: string[]
}

export interface AppPage extends Meta {
  /** three to five format ids for the hero's fan of pages, the best known in the middle */
  fan: string[]
  /** rows of the "At a glance" box after the generated "Opens" and "Saves" rows */
  glance: { label: string; text: T; src: string[] }[]
  /** 6–12 things the app does; `glyph` is a Lucide name from the icon data */
  features: { glyph: string; title: string; text: T; src: string[]; coming?: boolean }[]
  sections?: Section[]
  /** conversions planned but not built; the built ones are listed from the conversion pages */
  comingConversions?: Fact[]
  /** the page's own questions, or left out (Questions) */
  faq?: Faq[]
  /** 3–6 app page ids: "Related apps" */
  related: string[]
}

export interface FormatPage extends Meta {
  /** the format's full name: "Office Open XML document" */
  name: string
  facts: { label: string; value: T; src: string[] }[]
  /** 2–4 sections */
  sections: Section[]
  /** one line per app that opens it; the list itself is generated from file-kind.ts */
  apps: { app: string; text: T; src: string[] }[]
  compare?: { columns: string[]; rows: { label: string; cells: string[] }[]; src: string[] }
  /** the page's own questions, or left out (Questions) */
  faq?: Faq[]
  /** 3–6 format page ids: "Related formats" */
  related: string[]
}

export interface ConvertPage extends Meta {
  /** the app that does it (slug); its name is on the button */
  app: string
  why: { h2: string; text: T; src: string[] }
  /** 2–5 steps with the app's real menu words */
  steps: { title: string; text: T; src: string[] }[]
  kept: Fact[]
  changes: Fact[]
  sections?: Section[]
  /** the page's own questions, or left out (Questions) */
  faq?: Faq[]
  /** 3–6 page ids */
  related: string[]
}

/** a numbered step of a guide's section */
interface GuideStep {
  title: string
  text: T
  src: string[]
}
export interface GuideSection extends Section {
  /** numbered steps, before the paragraphs and the list */
  steps?: GuideStep[]
}
/** a guide (Guide pages): something that works across the apps */
export interface GuidePage extends Meta {
  /** a Lucide glyph for the guide's card on the hub */
  glyph: string
  /** app slugs whose generated Opens and Saves rows the page shows */
  apps?: string[]
  sections?: GuideSection[]
  /** the page's own questions (Questions); a guide has sections, questions or both */
  faq?: Faq[]
  /** 2–6 guide page ids: the "Guides" list at the end */
  related: string[]
}

/** pages.json */
export interface IndexPages {
  hub: Meta & { sections: Section[] }
  apps: Meta
  formats: Meta
  convert: Meta
}

export type PageKind = 'apps' | 'formats' | 'convert' | 'guides'
export type PageData = AppPage | FormatPage | ConvertPage | GuidePage

/**
 * The free sections an app page may have, in their order (Page templates › App page
 * structure): opening files from elsewhere, saving and exporting, other apps, the browser,
 * limits.
 */
const APP_SECTIONS: readonly RegExp[] = [
  /^Opening .+ files$/,
  /^Saving and exporting$/,
  /^With other apps$/,
  /^Browser support$/,
  /^Limits$/,
]

/** One finding: the file, the field (a JSON path) and why. */
export interface Issue {
  file: string
  field: string
  reason: string
}
export const formatIssue = (i: Issue) => `${i.file}: ${i.field || '(file)'}: ${i.reason}`

// --- the validator --------------------------------------------------------------------------

type Check = (value: unknown, path: string) => void

interface Ctx {
  file: string
  /** the English source: every fact names its sources */
  english: boolean
  issues: Issue[]
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** a text field holds no HTML and no block markup (Text) */
function textProblem(text: string): string | undefined {
  if (!text.trim()) return 'is empty'
  // markup inside `code` is text (`<video>`)
  if (/<\/?[a-z][^>]*>/i.test(text.replace(/`[^`]*`/g, '')))
    return 'holds HTML; only **bold**, `code` and [label](target)'
  if (/^\s*(?:#{1,6}\s|[-*]\s|\d+\.\s)/m.test(text))
    return 'holds a heading or list; lists are arrays'
  return undefined
}

function validator(ctx: Ctx) {
  const fail = (field: string, reason: string) => ctx.issues.push({ file: ctx.file, field, reason })

  const str =
    (opts: { text?: boolean } = {}): Check =>
    (v, path) => {
      if (typeof v !== 'string') return fail(path, 'must be a string')
      const problem = opts.text ? textProblem(v) : v.trim() ? undefined : 'is empty'
      if (problem) fail(path, problem)
    }
  const text = str({ text: true })
  const plain = str()
  const bool: Check = (v, path) => {
    if (typeof v !== 'boolean') fail(path, 'must be true or false')
  }
  const src: Check = (v, path) => {
    if (!Array.isArray(v) || !v.length || v.some((s) => typeof s !== 'string' || !s.trim()))
      return fail(path, 'must be a non-empty list of sources (a repository path or "general: …")')
  }
  const list =
    (item: Check, min = 0): Check =>
    (v, path) => {
      if (!Array.isArray(v)) return fail(path, 'must be a list')
      if (v.length < min) fail(path, `needs at least ${min} item${min === 1 ? '' : 's'}`)
      v.forEach((x, i) => item(x, `${path}[${i}]`))
    }
  /**
   * An object with these fields (`?` optional); `src` is required in English and optional in
   * a translation; other fields are refused.
   */
  const obj =
    (
      fields: Record<string, Check>,
      after?: (o: Record<string, unknown>, path: string) => void,
    ): Check =>
    (v, path) => {
      if (!isObject(v)) return fail(path, 'must be an object')
      const known = new Set<string>()
      for (const [spec, check] of Object.entries(fields)) {
        const optional = spec.endsWith('?') || (spec === 'src' && !ctx.english)
        const name = spec.replace(/\?$/, '')
        known.add(name)
        const at = path ? `${path}.${name}` : name
        if (v[name] === undefined) {
          if (!optional)
            fail(
              at,
              name === 'src' ? 'is missing: every English fact names a source' : 'is missing',
            )
          continue
        }
        check(v[name], at)
      }
      for (const key of Object.keys(v))
        if (!known.has(key)) fail(path ? `${path}.${key}` : key, 'is not a field of this shape')
      after?.(v, path)
    }
  /** a planned thing says "coming" in words too (Sources) */
  const comingSaysSo = (o: Record<string, unknown>, path: string) => {
    if (o.coming === true && ctx.english) {
      const words = [o.text, o.title].filter((x) => typeof x === 'string').join(' ')
      if (!/\bcoming\b/i.test(words))
        fail(`${path}.text`, 'is marked coming but does not say "coming"')
    }
  }
  const fact = obj({ text, src, 'coming?': bool }, comingSaysSo)
  /** the count and the other question rules are lib/questions.ts */
  const faq = list(obj({ q: plain, a: text, src }), 1)
  const section = obj(
    { h2: plain, 'paragraphs?': list(text, 1), 'list?': list(fact, 1), 'src?': src },
    (o, path) => {
      if (!o.paragraphs && !o.list) fail(path, 'needs paragraphs or a list')
      // a section of paragraphs only states facts: its sources are on the section
      if (ctx.english && o.paragraphs && !o.list && !o.src)
        fail(`${path}.src`, 'is missing: every English fact names a source')
    },
  )
  const pageId: Check = (v, path) => {
    if (
      typeof v !== 'string' ||
      !/^(?:help|apps|formats|convert|(?:guides|shortcuts)(?=\/))(?:\/[a-z0-9-]+)?$/.test(v)
    )
      fail(
        path,
        'must be a page id such as apps/pdf, formats/epub, convert/heic-to-jpg or guides/ai',
      )
  }
  /** a related list: 3–6 pages of one kind (Page templates › Related) */
  const relatedOf =
    (kind: 'apps' | 'formats'): Check =>
    (v, path) => {
      const id: Check = (x, at) => {
        if (typeof x !== 'string' || !new RegExp(`^${kind}/[a-z0-9]+$`).test(x))
          fail(
            at,
            `must be a ${kind === 'apps' ? 'app' : 'format'} page id such as ${kind === 'apps' ? 'apps/pdf' : 'formats/jpg'}`,
          )
      }
      list(id, 3)(v, path)
      if (Array.isArray(v) && v.length > 6) fail(path, 'has at most 6 page ids')
    }
  const meta = {
    title: (v: unknown, path: string) => {
      plain(v, path)
      if (typeof v === 'string' && !v.endsWith(' | GladOffice'))
        fail(path, 'must end with " | GladOffice"')
    },
    description: plain,
    h1: plain,
    lead: text,
  }
  const formatId: Check = (v, path) => {
    if (typeof v !== 'string' || !/^[a-z0-9]+$/.test(v))
      fail(path, 'must be a format id (a lower-case extension without the dot)')
  }
  const slug: Check = (v, path) => {
    if (typeof v !== 'string' || !/^[a-z]+$/.test(v)) fail(path, 'must be an app slug')
  }

  /** an app page's sections: only APP_SECTIONS, in their order (Page templates › App page structure) */
  const appSections: Check = (v, path) => {
    list(section)(v, path)
    if (!ctx.english || !Array.isArray(v)) return
    let last = -1
    v.forEach((sec, i) => {
      const h2 = isObject(sec) && typeof sec.h2 === 'string' ? sec.h2 : ''
      const kind = APP_SECTIONS.findIndex((re) => re.test(h2))
      if (kind < 0)
        fail(`${path}[${i}].h2`, `"${h2}" is not a section of an app page (APP_SECTIONS)`)
      else if (kind <= last)
        fail(`${path}[${i}].h2`, `"${h2}" comes after a section that follows it (APP_SECTIONS)`)
      else last = kind
    })
  }

  return {
    apps: obj({
      ...meta,
      fan: (v, path) => {
        list(formatId, 3)(v, path)
        if (Array.isArray(v) && v.length > 5) fail(path, 'has at most 5 format ids')
      },
      glance: list(obj({ label: plain, text, src })),
      features: list(
        obj(
          {
            glyph: (v, path) => {
              if (typeof v !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v))
                fail(path, 'must be a Lucide icon name in kebab-case')
            },
            title: plain,
            text,
            src,
            'coming?': bool,
          },
          comingSaysSo,
        ),
        ctx.english ? 1 : 0,
      ),
      'sections?': appSections,
      'comingConversions?': list(fact),
      'faq?': faq,
      related: relatedOf('apps'),
    }),
    formats: obj({
      ...meta,
      name: plain,
      facts: list(obj({ label: plain, value: text, src }), 1),
      sections: list(section, 1),
      apps: list(obj({ app: slug, text, src })),
      'compare?': obj(
        {
          columns: list(plain, 2),
          rows: list(obj({ label: plain, cells: list(plain) }), 1),
          src,
        },
        (o, path) => {
          const n = Array.isArray(o.columns) ? o.columns.length - 1 : 0
          if (Array.isArray(o.rows))
            o.rows.forEach((r, i) => {
              if (isObject(r) && Array.isArray(r.cells) && r.cells.length !== n)
                fail(
                  `${path}.rows[${i}].cells`,
                  `must have ${n} cells (columns[0] heads the row labels)`,
                )
            })
        },
      ),
      'faq?': faq,
      related: relatedOf('formats'),
    }),
    convert: obj({
      ...meta,
      app: slug,
      why: obj({ h2: plain, text, src }),
      steps: list(obj({ title: plain, text, src }), ctx.english ? 2 : 0),
      kept: list(fact, ctx.english ? 1 : 0),
      changes: list(fact, ctx.english ? 1 : 0),
      'sections?': list(section),
      'faq?': faq,
      related: list(pageId),
    }),
    // a guide (Guide pages): sections with optional steps, questions, or both
    guides: obj(
      {
        ...meta,
        glyph: (v, path) => {
          if (typeof v !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v))
            fail(path, 'must be a Lucide icon name in kebab-case')
        },
        'apps?': list(slug, 1),
        'sections?': list(
          obj(
            {
              h2: plain,
              'steps?': list(obj({ title: plain, text, src }), 1),
              'paragraphs?': list(text, 1),
              'list?': list(fact, 1),
              'src?': src,
            },
            (o, path) => {
              if (!o.steps && !o.paragraphs && !o.list)
                fail(path, 'needs steps, paragraphs or a list')
              if (ctx.english && o.paragraphs && !o.list && !o.src)
                fail(`${path}.src`, 'is missing: every English fact names a source')
            },
          ),
          1,
        ),
        'faq?': faq,
        // the other guides; apps and formats are linked from the text (Guide pages)
        related: (v, path) => {
          list((x, at) => {
            if (typeof x !== 'string' || !/^guides\/[a-z0-9-]+$/.test(x))
              fail(at, 'must be a guide page id such as guides/ai')
          }, 2)(v, path)
          if (Array.isArray(v) && v.length > 6) fail(path, 'has at most 6 page ids')
        },
      },
      (o, path) => {
        if (!o.sections && !o.faq)
          fail(path || 'sections', 'a guide needs sections, questions or both')
      },
    ),
    index: obj({
      hub: obj({ ...meta, sections: list(section) }),
      apps: obj(meta),
      formats: obj(meta),
      convert: obj(meta),
    }),
  }
}

/** The issues of one page file (`kind` from its folder); none when it matches its shape. */
export function validatePage(
  kind: PageKind,
  data: unknown,
  o: { file: string; english: boolean },
): Issue[] {
  const ctx: Ctx = { ...o, issues: [] }
  validator(ctx)[kind](data, '')
  return ctx.issues
}

/** The issues of a `pages.json`. */
export function validateIndexPages(data: unknown, o: { file: string; english: boolean }): Issue[] {
  const ctx: Ctx = { ...o, issues: [] }
  validator(ctx).index(data, '')
  return ctx.issues
}

/** Length guides (Shapes): reported, never refused. */
export function lengthNotes(data: Meta, file: string): Issue[] {
  const notes: Issue[] = []
  if (data.title.length < 40 || data.title.length > 70)
    notes.push({ file, field: 'title', reason: `${data.title.length} characters (guide 50–65)` })
  if (data.description.length < 100 || data.description.length > 170)
    notes.push({
      file,
      field: 'description',
      reason: `${data.description.length} characters (guide 120–160)`,
    })
  return notes
}

// --- no repeats (Writing rules) -----------------------------------------------------------

/** fields that are not the page's text: meta, headings, labels, questions and table cells */
const NOT_TEXT = new Set([
  'src',
  'related',
  'fan',
  'glyph',
  'app',
  'title',
  'description',
  'h1',
  'h2',
  'label',
  'q',
  'name',
  'columns',
  'cells',
])

function* textsOf(value: unknown, path = ''): Generator<[string, string]> {
  if (typeof value === 'string') yield [path, value]
  else if (Array.isArray(value))
    for (const [i, v] of value.entries()) yield* textsOf(v, `${path}[${i}]`)
  else if (isObject(value))
    for (const [k, v] of Object.entries(value))
      if (!NOT_TEXT.has(k)) yield* textsOf(v, path ? `${path}.${k}` : k)
}

/** a sentence on this many conversion pages is boilerplate (Writing rules, No boilerplate) */
const CONVERSION_REPEATS = 4

/** a text's sentences, its marks removed, lower-case, without the closing stop */
const sentencesOf = (text: string) =>
  text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|`/g, '')
    .split(/(?<=[.!?:;])\s+/)
    .map((x) => x.trim().replace(/\.$/, '').toLowerCase())

/**
 * Sentences said twice (Writing rules, No repeats): one of 30 characters or more twice in a
 * page's text, one of 40 or more on two app, format or guide pages or the hub, and one of 40 or more outside
 * the steps on CONVERSION_REPEATS conversion pages (their steps share the app's menu words by
 * design). Each finding names the page(s) and the sentence.
 */
export function repeatedSentences(pages: readonly [id: string, data: unknown][]): string[] {
  const found: string[] = []
  const across = new Map<string, Set<string>>()
  const conversions = new Map<string, Set<string>>()
  for (const [id, data] of pages) {
    const seen = new Map<string, string[]>()
    for (const [path, text] of textsOf(data))
      for (const sentence of sentencesOf(text)) {
        if (sentence.length >= 30) seen.set(sentence, [...(seen.get(sentence) ?? []), path])
        // a facts box's values are data two formats may share ("glTF 2.0")
        // app, format and guide pages and the hub (pages.json): each fact in one place
        if (
          sentence.length >= 40 &&
          (/^(?:apps|formats|guides)\//.test(id) || id === 'pages.json') &&
          !/^facts\[\d+\]\.value$/.test(path)
        )
          across.set(sentence, (across.get(sentence) ?? new Set()).add(id))
        if (sentence.length >= 40 && id.startsWith('convert/') && !path.startsWith('steps'))
          conversions.set(sentence, (conversions.get(sentence) ?? new Set()).add(id))
      }
    for (const [sentence, paths] of seen)
      if (paths.length > 1) found.push(`${id}: "${sentence}" twice (${paths.join(', ')})`)
  }
  for (const [sentence, ids] of across)
    if (ids.size > 1) found.push(`${[...ids].join(', ')}: "${sentence}"`)
  for (const [sentence, ids] of conversions)
    if (ids.size >= CONVERSION_REPEATS) found.push(`${[...ids].join(', ')}: "${sentence}"`)
  return found
}
