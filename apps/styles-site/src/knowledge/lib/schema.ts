// SPDX-License-Identifier: Apache-2.0
// The Knowledge site's page data (docs/spec/knowledge-site.md, Content files): the shapes of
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
export interface Faq {
  q: string
  a: T
  src: string[]
}
/** the shared answers (src/knowledge/i18n/en.ts) */
export const SHARED_ANSWERS = ['offline', 'free', 'uploaded', 'account'] as const
export type SharedAnswer = (typeof SHARED_ANSWERS)[number]
/** a shared answer by its id instead of q and a */
export type FaqItem = Faq | { shared: SharedAnswer }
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
  privacy: { h2: string; text: T; src: string[] }
  /** 5–9 */
  faq: FaqItem[]
  /** 3–6 page ids */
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
  /** 4–7 */
  faq: FaqItem[]
  /** 3–6 format ids or page ids */
  related: string[]
}

export interface ConvertPage extends Meta {
  /** the app that does it (slug); its name is on the button */
  app: string
  why: { h2: string; text: T; src: string[] }
  /** 3–5 steps with the app's real menu words */
  steps: { title: string; text: T; src: string[] }[]
  kept: Fact[]
  changes: Fact[]
  sections?: Section[]
  /** 4–8 */
  faq: FaqItem[]
  /** 3–6 page ids */
  related: string[]
}

/** pages.json */
export interface IndexPages {
  hub: Meta & { sections: Section[] }
  apps: Meta
  formats: Meta
  convert: Meta
}

export type PageKind = 'apps' | 'formats' | 'convert'
export type PageData = AppPage | FormatPage | ConvertPage

/** One finding: the file, the field (a JSON path) and why. */
export interface Issue {
  file: string
  field: string
  reason: string
}
export const formatIssue = (i: Issue) => `${i.file}: ${i.field || '(file)'}: ${i.reason}`

// --- the validator --------------------------------------------------------------------------

/** Spec minimums (No thin pages; the writer brief): own questions before the shared ones. */
export const MIN_OWN_FAQ: Record<PageKind, number> = { apps: 5, formats: 4, convert: 4 }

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
  const fail = (field: string, reason: string) =>
    ctx.issues.push({ file: ctx.file, field, reason })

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
    (fields: Record<string, Check>, after?: (o: Record<string, unknown>, path: string) => void): Check =>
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
            fail(at, name === 'src' ? 'is missing: every English fact names a source' : 'is missing')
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
  const faqItem: Check = (v, path) => {
    if (isObject(v) && 'shared' in v) {
      if (Object.keys(v).length !== 1) fail(path, 'a shared answer has only `shared`')
      if (!(SHARED_ANSWERS as readonly string[]).includes(v.shared as string))
        fail(`${path}.shared`, `must be one of ${SHARED_ANSWERS.join(', ')}`)
      return
    }
    obj({ q: plain, a: text, src })(v, path)
  }
  const faq =
    (kind: PageKind): Check =>
    (v, path) => {
      list(faqItem)(v, path)
      if (!Array.isArray(v) || !ctx.english) return
      const own = v.filter((x) => !(isObject(x) && 'shared' in x)).length
      if (own < MIN_OWN_FAQ[kind])
        fail(path, `needs at least ${MIN_OWN_FAQ[kind]} own questions (shared answers do not count)`)
      const shared = v.filter((x) => isObject(x) && 'shared' in x).map((x) => (x as { shared: string }).shared)
      if (new Set(shared).size !== shared.length) fail(path, 'names a shared answer twice')
    }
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
    if (typeof v !== 'string' || !/^(?:knowledge|apps|formats|convert)(?:\/[a-z0-9-]+)?$/.test(v))
      fail(path, 'must be a page id such as apps/pdf, formats/epub or convert/heic-to-jpg')
  }
  const relatedId: Check = (v, path) => {
    // a format page's related list may name bare format ids
    if (typeof v === 'string' && /^[a-z0-9]+$/.test(v) && !['knowledge', 'apps', 'formats', 'convert'].includes(v)) return
    pageId(v, path)
  }
  const meta = {
    title: (v: unknown, path: string) => {
      plain(v, path)
      if (typeof v === 'string' && !v.endsWith(' | GladOffice')) fail(path, 'must end with " | GladOffice"')
    },
    description: plain,
    h1: plain,
    lead: text,
  }
  const formatId: Check = (v, path) => {
    if (typeof v !== 'string' || !/^[a-z0-9]+$/.test(v)) fail(path, 'must be a format id (a lower-case extension without the dot)')
  }
  const slug: Check = (v, path) => {
    if (typeof v !== 'string' || !/^[a-z]+$/.test(v)) fail(path, 'must be an app slug')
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
      'sections?': list(section),
      'comingConversions?': list(fact),
      privacy: obj({ h2: plain, text, src }),
      faq: faq('apps'),
      related: list(pageId),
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
                fail(`${path}.rows[${i}].cells`, `must have ${n} cells (columns[0] heads the row labels)`)
            })
        },
      ),
      faq: faq('formats'),
      related: list(relatedId),
    }),
    convert: obj({
      ...meta,
      app: slug,
      why: obj({ h2: plain, text, src }),
      steps: list(obj({ title: plain, text, src }), ctx.english ? 3 : 0),
      kept: list(fact, ctx.english ? 1 : 0),
      changes: list(fact, ctx.english ? 1 : 0),
      'sections?': list(section),
      faq: faq('convert'),
      related: list(pageId),
    }),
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
    notes.push({ file, field: 'description', reason: `${data.description.length} characters (guide 120–160)` })
  return notes
}
