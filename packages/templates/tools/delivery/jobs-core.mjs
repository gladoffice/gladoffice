// SPDX-License-Identifier: MIT
/**
 * Pure helpers for the model jobs of a template delivery (IMPORT.md, Model work): shards,
 * the evidence each job reads, the checks its output must pass and the edits that write it
 * into a template's JSON text without reformatting the file. Used by tools/delivery/jobs.mjs
 * and src/delivery-jobs.test.ts.
 */
import { member, parseWithOffsets } from '../infer-roles-core.mjs'
import { completedPalette } from '../import-delivery-core.mjs'
import { DECO_KINDS, ELEMENT_ROLES, ORNAMENT_KINDS } from '../../scripts/validate-rules.mjs'

/** model, effort and templates per shard of each kind (owner rules, AGENTS.md) */
export const KINDS = {
  'styles-looks': { model: 'gpt-6-astra', effort: 'xhigh', size: 42 },
  'tags-en': { model: 'gpt-6-astra', effort: 'xhigh', size: 85 },
  'tags-i18n': { model: 'gpt-6-astra', effort: 'xhigh', size: 85 },
  lexicon: { model: 'gpt-6-astra', effort: 'xhigh', size: 400 },
  deco: { model: 'gpt-6-astra', effort: 'xhigh', size: 30 },
  roles: { model: 'gpt-6-astra', effort: 'xhigh', size: 12 },
  tr: { model: 'gpt-6.1-sol', effort: 'xhigh', size: 100 },
}

/** The k-th of N batches (k = 1…N): every N-th id from the k-th on. */
export function batchOf(ids, spec) {
  const m = /^(\d+)\/(\d+)$/.exec(String(spec))
  if (!m || +m[1] < 1 || +m[1] > +m[2]) throw new Error(`--batch takes k/N with 1 ≤ k ≤ N: ${spec}`)
  const [k, n] = [+m[1], +m[2]]
  return [...ids].sort().filter((_, i) => i % n === k - 1)
}

/** `items` cut into shards of at most `size`, as even as possible */
export function shards(items, size) {
  if (!items.length) return []
  const n = Math.ceil(items.length / size)
  const per = Math.ceil(items.length / n)
  const out = []
  for (let i = 0; i < items.length; i += per) out.push(items.slice(i, i + per))
  return out
}

export const shardName = (kind, n) => `${kind}-${String(n).padStart(2, '0')}`

// ───────────────────────── evidence

/** the contact sheets of the styles-looks job (tools/delivery/sheets.mjs): 3 × 2 templates */
export const SHEET = { cols: 3, rows: 2, width: 1920, height: 1280 }

/** the pages (0-based) the styles-looks job renders: the first, the middle and the last */
export const samplePages = (n) => [...new Set([0, Math.floor(n / 2), n - 1])].filter((i) => i >= 0)

/**
 * Where each template of a shard is shown: its renders (`render/<id>/p<N>.jpg`), its
 * contact sheet (`sheets/sheet-NN.jpg`) and its numbered cell on it (1-based).
 */
export function sheetPlan(templates) {
  const per = SHEET.cols * SHEET.rows
  return templates.map((t, i) => ({
    id: t.id,
    pages: t.pages.length,
    renders: samplePages(t.pages.length).map((p) => `render/${t.id}/p${p + 1}.jpg`),
    sheet: `sheets/sheet-${String(Math.floor(i / per) + 1).padStart(2, '0')}.jpg`,
    cell: (i % per) + 1,
  }))
}

/** every element of a page, with its page-space box (group children sit relative to it) */
export function flatElements(elements, dx = 0, dy = 0, out = []) {
  for (const el of elements ?? []) {
    const x = dx + (el.x ?? 0)
    const y = dy + (el.y ?? 0)
    out.push({ el, x, y })
    if (el.type === 'group') flatElements(el.children, x, y, out)
  }
  return out
}

const LABELS = ['subject', 'composition', 'medium', 'texture', 'light', 'style', 'mood', 'palette']

/**
 * The lines of a generation prompt that say what the picture is and how it is made:
 * its labelled sentences ("Subject: …", "Medium: …"), else its start.
 */
export function promptLines(prompt, max = 900) {
  if (!prompt) return undefined
  const text = String(prompt).replace(/\s+/g, ' ').trim()
  const re = new RegExp(`\\b(${LABELS.join('|')})\\s*:`, 'gi')
  const marks = [...text.matchAll(re)]
  let out
  if (marks.length >= 2) {
    const parts = marks.map((m, i) =>
      text.slice(m.index, i + 1 < marks.length ? marks[i + 1].index : undefined).trim(),
    )
    out = parts.filter((p) => !/^palette\s*:/i.test(p)).join(' ')
  } else out = text
  return out.length > max ? `${out.slice(0, max)}…` : out
}

/** the text of a prompt's labelled sentence ("Subject: …"), up to the next label */
export function labelled(prompt, label) {
  const re = new RegExp(
    `\\b${label}\\s*:\\s*([^]*?)(?=\\s+[A-Z][A-Za-z]{2,15}( [a-z]+)?\\s*:\\s|$)`,
  )
  const m = re.exec(String(prompt ?? ''))
  return m ? m[1].trim() : undefined
}

/** the plain "Subject:" sentence of a prompt, if it has one */
export const subjectOf = (prompt) => labelled(prompt, 'Subject')

/** the art-direction notes of a picture drawn in code: comments, title and what it draws */
export function codeArtNotes(source, max = 600) {
  if (!source) return undefined
  const notes = [
    ...source.matchAll(
      /<!--([^]*?)-->|\/\*([^]*?)\*\/|<title>([^]*?)<\/title>|<desc>([^]*?)<\/desc>/g,
    ),
  ]
    .map((m) => (m[1] ?? m[2] ?? m[3] ?? m[4]).replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  const tags = {}
  for (const m of source.matchAll(
    /<(path|circle|ellipse|rect|polygon|polyline|line|text|image|g|div|svg)\b/g,
  ))
    tags[m[1]] = (tags[m[1]] ?? 0) + 1
  const draws = Object.entries(tags)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k}×${v}`)
    .join(', ')
  const text = [notes.join(' | '), draws && `draws ${draws}`].filter(Boolean).join('; ')
  return text.length > max ? `${text.slice(0, max)}…` : text
}

/**
 * What the style classifier reads about one template (tools/delivery/prompts/styles-looks.md):
 * `ctx` gives `manifest` (asset name → record), `families` (font family → hosted record)
 * and `source(path)` (an asset source's text, or undefined).
 */
export function styleEvidence(t, ctx) {
  const { manifest = {}, families = {}, source = () => undefined } = ctx
  const pageArea = t.width * t.height
  const short = Math.min(t.width, t.height)
  const fonts = new Map()
  const elements = { text: 0, shape: 0, line: 0, group: 0 }
  const shapes = {}
  const pictures = {
    assets: 0,
    placeholders: 0,
    fullBleed: 0,
    circle: 0,
    rounded: 0,
    masks: /** @type {unknown[]} */ ([]),
    small: 0,
    rotated: 0,
    bordered: 0,
  }
  const assets = new Map()
  let largest = 0
  for (const page of t.pages ?? []) {
    for (const { el } of flatElements(page.elements)) {
      if (el.type in elements) elements[el.type]++
      if (el.type === 'shape')
        shapes[el.shapeId ?? 'path'] = (shapes[el.shapeId ?? 'path'] ?? 0) + 1
      if (el.type === 'text') {
        const f = fonts.get(el.fontFamily) ?? { max: 0, chars: 0 }
        f.max = Math.max(f.max, el.fontSize ?? 0)
        f.chars += String(el.text ?? '').length
        fonts.set(el.fontFamily, f)
        largest = Math.max(largest, el.fontSize ?? 0)
      }
      if (el.type !== 'image') continue
      const src = String(el.src ?? '')
      if (!src.startsWith('asset:') && !src.startsWith('data:')) {
        pictures.placeholders++
        continue
      }
      pictures.assets++
      const share = ((el.width ?? 0) * (el.height ?? 0)) / pageArea
      if (share >= 0.85) pictures.fullBleed++
      if (share < 0.04) pictures.small++
      if (el.radius === 'circle') pictures.circle++
      else if (typeof el.radius === 'number' && el.radius >= 0.25 * Math.min(el.width, el.height))
        pictures.rounded++
      if (el.mask) pictures.masks.push(el.mask)
      if (el.rotation) pictures.rotated++
      if (el.borderWidth) pictures.bordered++
      if (!src.startsWith('asset:')) continue
      const name = src.slice(6)
      const a = assets.get(name) ?? { uses: 0, area: 0 }
      a.uses++
      a.area = Math.max(a.area, share)
      assets.set(name, a)
    }
  }
  return {
    id: t.id,
    name: t.name,
    category: t.category,
    size: `${t.width}x${t.height}`,
    pages: t.pages?.length ?? 0,
    description: t.description,
    tags: t.tags,
    i18nNames: { zh: t.i18n?.zh?.name, fr: t.i18n?.fr?.name },
    palette: t.palette,
    fonts: [...fonts].map(
      ([family, f]) =>
        `${family} [${families[family]?.category ?? 'unknown'}] max ${f.max}px, ${f.chars} chars`,
    ),
    largestTextToShortSide: Math.round((largest / short) * 1000) / 1000,
    elements: {
      ...elements,
      topShapes: Object.entries(shapes)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([k, v]) => `${k}×${v}`),
    },
    pictures,
    // the eight largest, so a long deck stays readable
    assets: [...assets]
      .sort((a, b) => b[1].area - a[1].area)
      .slice(0, 8)
      .map(([name, use]) => {
        const m = manifest[name] ?? {}
        const record = {
          file: name,
          kind: m.kind,
          method: m.method,
          generator: m.generator,
          size: m.width && `${m.width}x${m.height}`,
          areaOnPage: `${Math.round(use.area * 100)}%`,
          uses: use.uses,
        }
        if (name.endsWith('.png')) record.png = true
        if (m.description) record.description = m.description
        const prompt = promptLines(m.prompt)
        if (prompt) record.prompt = prompt
        if (m.method === 'code' && m.source) record.codeArt = codeArtNotes(source(m.source))
        return record
      }),
  }
}

/** the on-canvas words of a template, for the tag writer: ` | ` between texts, at most `max` */
export function canvasText(t, max = 400) {
  const parts = []
  for (const page of t.pages ?? [])
    for (const { el } of flatElements(page.elements))
      if (el.type === 'text') {
        const s = String(el.text ?? '')
          .replace(/\s+/g, ' ')
          .trim()
        if (s && !parts.includes(s)) parts.push(s)
      }
  const text = parts.join(' | ')
  return text.length > max ? `${text.slice(0, max)}…` : text
}

/** the pictures a template ships, as the tag writer reads them */
export function pictureFacts(t, manifest) {
  const names = new Set()
  for (const page of t.pages ?? [])
    for (const { el } of flatElements(page.elements))
      if (el.type === 'image' && String(el.src ?? '').startsWith('asset:'))
        names.add(el.src.slice(6))
  return [...names].map((name) => {
    const m = manifest[name] ?? {}
    const out = { kind: m.kind }
    const subject = subjectOf(m.prompt)
    if (subject) out.subject = subject.slice(0, 300)
    const medium = labelled(m.prompt, 'Medium')
    if (medium) out.medium = medium.slice(0, 200)
    if (!subject && m.prompt) out.subject = promptLines(m.prompt, 300)
    if (m.description) out.description = m.description
    return out
  })
}

/** input record of the English tag job */
export function tagsEnInput(t, { manifest, styleName, und = false }) {
  const out = {
    id: t.id,
    category: t.category,
    name: t.name,
    description: t.description,
    tags: t.tags,
  }
  if (t.styles?.length) out.styles = t.styles.map((s) => `${s} (${styleName(s)?.en ?? s})`)
  if (t.looks?.length) out.looks = t.looks.map((s) => `${s} (${styleName(s)?.en ?? s})`)
  out.palette = t.palette
  out.text = canvasText(t)
  const pictures = pictureFacts(t, manifest)
  if (pictures.length) out.pictures = pictures
  if (und) out.detectedLang = 'und'
  return out
}

/** input record of the Chinese and French tag job */
export function tagsI18nInput(t, { styleName }) {
  return {
    id: t.id,
    category: t.category,
    name: t.name,
    description: t.description,
    tags: t.tags,
    styles: (t.styles ?? []).map((s) => {
      const n = styleName(s)
      return `${s} (${n?.en ?? s} / ${n?.zh ?? ''})`
    }),
    looks: (t.looks ?? []).map((s) => {
      const n = styleName(s)
      return `${s} (${n?.en ?? s} / ${n?.zh ?? ''})`
    }),
    zh: { name: t.i18n?.zh?.name, tags: t.i18n?.zh?.tags ?? [] },
    fr: { name: t.i18n?.fr?.name, tags: t.i18n?.fr?.tags ?? [] },
  }
}

// ───────────────────────── output checks (each returns a list of problems)

const keysProblems = (output, ids) => {
  if (!output || typeof output !== 'object' || Array.isArray(output)) return ['not a JSON object']
  const want = new Set(ids)
  const out = []
  for (const id of ids) if (!(id in output)) out.push(`${id}: missing`)
  for (const id of Object.keys(output)) if (!want.has(id)) out.push(`${id}: not asked for`)
  return out
}

/**
 * The styles-looks job's output (`{ "<id>": { styles: [], looks: [], confidence } }`: 1-3
 * styles, 0-2 looks, confidence high, medium or low when given) against the
 * picker's styles and the templates' looks (`vocab.styles`, `vocab.looks`: id → group;
 * `vocab.aliases`: old spelling → id). The ids come back resolved in `result` (aliases
 * mapped, duplicates dropped), so merging writes vocabulary ids only.
 */
const CONFIDENCE = ['high', 'medium', 'low']

export function checkStylesLooks(output, ids, vocab) {
  const problems = keysProblems(output, ids)
  const result = {}
  const resolve = (id) => vocab.aliases?.[id] ?? id
  for (const id of ids) {
    const entry = output?.[id]
    if (entry === undefined) continue
    if (
      !entry ||
      typeof entry !== 'object' ||
      !Array.isArray(entry.styles) ||
      !Array.isArray(entry.looks)
    ) {
      problems.push(`${id}: not { styles, looks }`)
      continue
    }
    const styles = []
    const looks = []
    for (const given of entry.styles) {
      const s = resolve(given)
      if (vocab.looks.has(s)) problems.push(`${id}: "${given}" is a look, not a style`)
      else if (!vocab.styles.has(s)) problems.push(`${id}: unknown style "${given}"`)
      else if (!styles.includes(s)) styles.push(s)
    }
    for (const given of entry.looks) {
      const l = resolve(given)
      if (vocab.styles.has(l)) problems.push(`${id}: "${given}" is a style, not a look`)
      else if (!vocab.looks.has(l)) problems.push(`${id}: unknown look "${given}"`)
      else if (!looks.includes(l)) looks.push(l)
    }
    if (!styles.length) problems.push(`${id}: no style (at least 1)`)
    if (styles.length > 3) problems.push(`${id}: ${styles.length} styles (at most 3)`)
    if (entry.confidence !== undefined && !CONFIDENCE.includes(entry.confidence))
      problems.push(`${id}: confidence "${entry.confidence}" is not ${CONFIDENCE.join(', ')}`)
    if (looks.length > 2) problems.push(`${id}: ${looks.length} looks (at most 2)`)
    if (looks.filter((l) => vocab.looks.get(l) === 'layout').length > 1)
      problems.push(`${id}: more than one layout look`)
    result[id] = { styles, looks }
  }
  return { problems, result }
}

const PROCESS_WORDS = new Set(
  'editable original artwork original artwork practical material design template layout content customizable print-ready a and'.split(
    ' ',
  ),
)
const LANG_CODE = /^(?!(ai|or)$)[a-z]{2}(-([A-Z]{2}|[A-Z][a-z]{3}))?$/ // not the words "ai" and "or" (French for gold), not "lo-fi" or "co-op"

/** a list of tags: `min`-`max` non-empty, trimmed strings, no case-insensitive duplicates */
export function tagListProblems(where, list, { min = 3, max = 22, zh = false } = {}) {
  if (!Array.isArray(list)) return [`${where}: not a list`]
  const out = []
  if (list.length < min || list.length > max)
    out.push(`${where}: ${list.length} tags (${min}-${max})`)
  const seen = new Set()
  for (const tag of list) {
    if (typeof tag !== 'string' || !tag.trim() || tag !== tag.trim()) {
      out.push(`${where}: empty or untrimmed tag ${JSON.stringify(tag)}`)
      continue
    }
    const key = tag.toLowerCase()
    if (seen.has(key)) out.push(`${where}: duplicate "${tag}"`)
    seen.add(key)
    if (PROCESS_WORDS.has(key)) out.push(`${where}: process word "${tag}"`)
    if (!zh && LANG_CODE.test(tag)) out.push(`${where}: bare language code "${tag}"`)
  }
  return out
}

export function checkTagsEn(output, ids, { lang = {}, und = [] } = {}) {
  const problems = keysProblems(output, ids)
  for (const id of ids) if (id in (output ?? {})) problems.push(...tagListProblems(id, output[id]))
  for (const id of und)
    if (lang[id] !== undefined && !/^[a-z]{2,3}$/.test(lang[id]))
      problems.push(`${id}: lang "${lang[id]}" is not an ISO 639-1 code`)
  return problems
}

const HAN = /\p{Script=Han}/u
export function checkTagsI18n(output, ids) {
  const problems = keysProblems(output, ids)
  for (const id of ids) {
    const o = output?.[id]
    if (!o) continue
    problems.push(...tagListProblems(`${id} zh`, o.zh, { max: 20, zh: true }))
    problems.push(...tagListProblems(`${id} fr`, o.fr, { max: 20 }))
    for (const tag of Array.isArray(o.zh) ? o.zh : [])
      if (typeof tag === 'string' && !HAN.test(tag) && !/^[\p{Script=Latin}0-9 .&+-]+$/u.test(tag))
        problems.push(`${id} zh: "${tag}" is neither Chinese nor a Latin name`)
  }
  return problems
}

export function checkLexicon(output, concepts) {
  const problems = keysProblems(output, concepts)
  for (const c of concepts) {
    const terms = output?.[c]
    if (terms === undefined) continue
    if (
      !Array.isArray(terms) ||
      terms.length < 1 ||
      terms.length > 3 ||
      terms.some((x) => typeof x !== 'string' || !x.trim() || x !== x.trim()) ||
      new Set(terms).size !== terms.length
    )
      problems.push(`${c}: needs 1-3 distinct trimmed terms`)
  }
  return problems
}

/** decisions: "<template>/<page>/<element>" → "<deco>[/<ornamentKind>]" or null */
export function checkDeco(output, keys) {
  const problems = keysProblems(output, keys)
  for (const k of keys) {
    const v = output?.[k]
    if (v === null || v === undefined) continue
    const [deco, kind, extra] = String(v).split('/')
    if (!DECO_KINDS.includes(deco)) problems.push(`${k}: unknown decoration kind "${deco}"`)
    if (kind !== undefined && (deco !== 'ornament' || !ORNAMENT_KINDS.includes(kind)))
      problems.push(`${k}: "${v}": an ornament kind only follows ornament`)
    if (extra !== undefined) problems.push(`${k}: "${v}" has too many parts`)
  }
  return problems
}

/** corrections: [{ template, page, element, role }] for templates in `ids` */
export function checkRoles(output, ids) {
  if (!Array.isArray(output)) return ['not a JSON array']
  const want = new Set(ids)
  const problems = []
  for (const [i, c] of output.entries()) {
    if (!want.has(c?.template)) problems.push(`#${i}: template ${c?.template} not asked for`)
    if (!c?.page || !c?.element) problems.push(`#${i}: needs page and element`)
    if (c?.role !== null && !ELEMENT_ROLES.includes(c?.role))
      problems.push(`#${i}: unknown role "${c?.role}"`)
  }
  return problems
}

// ───────────────────────── edits that keep the file's own formatting

/** `values` written like the array `node` of `text` is (one line or one item per line) */
export function formatArrayLike(text, node, values) {
  const items = values.map((v) => JSON.stringify(v))
  if (!node || node.type !== 'array' || !node.items.length) return `[${items.join(', ')}]`
  const first = node.items[0]
  const last = node.items[node.items.length - 1]
  const open = text.slice(node.start + 1, first.start)
  const close = text.slice(last.end, node.end - 1)
  const sep =
    node.items.length > 1 ? text.slice(first.end, node.items[1].start) : open ? `,${open}` : ', '
  return items.length ? `[${open}${items.join(sep)}${close}]` : '[]'
}

const applyEdits = (text, edits) => {
  let out = text
  for (const e of [...edits].sort((a, b) => b.pos - a.pos))
    out = out.slice(0, e.pos) + e.str + out.slice(e.end ?? e.pos)
  return out
}

/** the object node at `path` (keys) below `root`, or undefined */
export function nodeAt(root, path) {
  let node = root
  for (const key of path) {
    node = node?.type === 'object' ? member(node, key)?.value : undefined
    if (!node) return undefined
  }
  return node
}

/**
 * Set member `key` of the object at `path` to `value`: replace it where it exists, else
 * insert it right after member `after` (or last), in the file's own spacing. An array value
 * is written like `like` (a member name of the same object) or the old value.
 */
export function setMember(
  text,
  path,
  key,
  value,
  { after, like } = /** @type {{ after?: string, like?: string }} */ ({}),
) {
  const root = parseWithOffsets(text)
  const obj = nodeAt(root, path)
  if (!obj || obj.type !== 'object') throw new Error(`no object at ${path.join('.') || 'top'}`)
  const old = member(obj, key)
  const model = old?.value ?? (like ? member(obj, like)?.value : undefined)
  const str = Array.isArray(value) ? formatArrayLike(text, model, value) : JSON.stringify(value)
  if (old) return applyEdits(text, [{ pos: old.value.start, end: old.value.end, str }])
  const at = after ? obj.members.findIndex((m) => m.key === after) : obj.members.length - 1
  if (at < 0) throw new Error(`no member "${after}" at ${path.join('.') || 'top'}`)
  const m = obj.members[at]
  const colon = text.slice(m.keyEnd, m.valueStart)
  const pair = `${JSON.stringify(key)}${colon}${str}`
  if (at + 1 < obj.members.length) {
    const next = obj.members[at + 1]
    const sep = text.slice(m.value.end, next.keyStart)
    return applyEdits(text, [{ pos: next.keyStart, str: pair + sep }])
  }
  const prev = obj.members[at - 1]
  const sep = prev ? text.slice(prev.value.end, m.keyStart) : ', '
  return applyEdits(text, [{ pos: m.value.end, str: sep + pair }])
}

/**
 * Apply `edit(text) → text` and prove that the result parses to `expected(parsed)`:
 * nothing but the intended fields changed.
 */
export function guardedEdit(text, edit, expected) {
  const before = JSON.parse(text)
  const out = edit(text)
  const want = expected(structuredClone(before))
  if (JSON.stringify(JSON.parse(out)) !== JSON.stringify(want))
    throw new Error('the edit changed more than the intended fields')
  return out
}

/**
 * A template's JSON text with members of its `i18n` entries set, `entries` being language →
 * { member: value }: replaced where they are, else added last (so `source`, set last, ends
 * a new entry's members on one line; template-semantics.md, Translations, Source hashes).
 * Every other byte is kept and proved unchanged by parsing.
 * @param {string} text
 * @param {Record<string, Record<string, unknown>>} entries
 * @returns {string}
 */
export function setI18nMembers(text, entries) {
  const sets = Object.entries(entries).flatMap(([lang, members]) =>
    Object.entries(members).map(
      ([key, value]) => /** @type {[string, string, unknown]} */ ([lang, key, value]),
    ),
  )
  if (!sets.length) return text
  return guardedEdit(
    text,
    (s) => sets.reduce((out, [lang, key, value]) => setMember(out, ['i18n', lang], key, value), s),
    (t) => {
      for (const [lang, key, value] of sets) t.i18n[lang][key] = value
      return t
    },
  )
}

/**
 * A template's JSON text with its palette completed (`completedPalette`), every other byte
 * kept and proved unchanged by parsing, or null when nothing is missing.
 * @param {string} text
 * @returns {string | null}
 */
export function completePaletteText(text) {
  const palette = completedPalette(JSON.parse(text))
  if (!palette) return null
  return guardedEdit(
    text,
    (s) => setMember(s, [], 'palette', palette),
    (x) => ({ ...x, palette }),
  )
}

/** where an element sits: [index path of pages[p].elements…] by element id */
export function elementPath(elements, id, path = []) {
  for (const [i, el] of (elements ?? []).entries()) {
    if (el.id === id) return [...path, i]
    if (el.type === 'group') {
      const found = elementPath(el.children, id, [...path, i])
      if (found) return found
    }
  }
  return undefined
}

/** set an element's role in a template's JSON text (page: page id or 1-based number) */
export function setRole(text, page, elementId, role) {
  const t = JSON.parse(text)
  const pageIndex = t.pages.findIndex((p, i) => p.id === page || i + 1 === Number(page))
  if (pageIndex < 0) throw new Error(`no page ${page}`)
  const path = elementPath(t.pages[pageIndex].elements, elementId)
  if (!path) throw new Error(`no element ${elementId} on page ${page}`)
  const root = parseWithOffsets(text)
  let node = member(root, 'pages').value.items[pageIndex]
  let list = member(node, 'elements').value
  for (const i of path) {
    node = list.items[i]
    list = member(node, 'children')?.value
  }
  const old = member(node, 'role')
  if (role === null) {
    if (!old) return text
    const i = node.members.indexOf(old)
    const prev = node.members[i - 1]
    const next = node.members[i + 1]
    // drop the member and the separator before it (or after it when it is first)
    return prev
      ? text.slice(0, prev.value.end) + text.slice(old.value.end)
      : text.slice(0, old.keyStart) + text.slice(next.keyStart)
  }
  if (old)
    return applyEdits(text, [
      { pos: old.value.start, end: old.value.end, str: JSON.stringify(role) },
    ])
  const idMember = member(node, 'id')
  const next = node.members[node.members.indexOf(idMember) + 1]
  const colon = text.slice(idMember.keyEnd, idMember.valueStart)
  const sep = next ? text.slice(idMember.value.end, next.keyStart) : ', '
  return applyEdits(text, [
    next
      ? { pos: next.keyStart, str: `"role"${colon}${JSON.stringify(role)}${sep}` }
      : { pos: idMember.value.end, str: `${sep}"role"${colon}${JSON.stringify(role)}` },
  ])
}
