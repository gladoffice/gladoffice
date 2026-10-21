// SPDX-License-Identifier: MIT
/**
 * Pure helpers of tools/import-delivery.mjs (IMPORT.md): delivery file names and merge
 * notes, the delivery's own SHA-256 list, what may be copied, the author format, the
 * delivery report's sections and the checks that tell an old-standard template from a
 * restylable one. No file system access here, so the tests can drive every rule.
 */
import { createHash } from 'node:crypto'

/** A delivery zip as gladoffice_delta.py names it: gladoffice-templates-delta-<NNN>-<stamp>.zip */
export const DELIVERY_ZIP = /^gladoffice-templates-delta-(\d{3,})-[\w-]+\.zip$/
/** One of its parts: <zip>.partNNN */
export const DELIVERY_PART = /^(gladoffice-templates-delta-\d{3,}-[\w-]+\.zip)\.part(\d{3})$/
/** Its merge note: <zip without .zip>- plus "merge note" in Chinese, .txt (MERGE_NOTE) */
export const MERGE_NOTE = /^(gladoffice-templates-delta-\d{3,}-[\w-]+)-合并说明\.txt$/

/** Repository paths a delivery may write (gladoffice_delta.py DELIVER_FILES). */
export const DELIVER_PREFIXES = [
  'packages/templates/templates/',
  'packages/templates/assets/img/',
  'packages/templates/assets/src/',
]
/** JSON maps a delivery adds keys to (gladoffice_delta.py DELIVER_JSON). */
export const DELIVER_JSON = [
  'packages/templates/assets/manifest.json',
  'packages/templates/remakes/',
]

/**
 * Groups file names (no directories) into deliveries: { seq, zip, parts, note } by
 * delivery number. A delivery is a whole zip, or parts with their merge note.
 * @param {string[]} names
 */
export function groupDeliveryFiles(names) {
  const byZip = new Map()
  const get = (zip) => {
    if (!byZip.has(zip)) {
      const seq = Number(zip.match(DELIVERY_ZIP)?.[1])
      byZip.set(zip, { seq, zip, whole: false, parts: [], note: null })
    }
    return byZip.get(zip)
  }
  for (const name of names) {
    let m
    if (DELIVERY_ZIP.test(name)) get(name).whole = true
    else if ((m = name.match(DELIVERY_PART))) get(m[1]).parts.push(name)
    else if ((m = name.match(MERGE_NOTE))) get(`${m[1]}.zip`).note = name
  }
  const out = [...byZip.values()].sort((a, b) => a.seq - b.seq || a.zip.localeCompare(b.zip))
  for (const d of out) d.parts.sort()
  const seqs = out.map((d) => d.seq)
  const dup = seqs.find((s, i) => seqs.indexOf(s) !== i)
  if (dup !== undefined) throw new Error(`two deliveries numbered ${dup}`)
  return out
}

/**
 * The sizes and SHA-256 a merge note gives (gladoffice_delta.py merge_note):
 * { size, sha256, parts: [{ name, sha256, size }] }.
 * @param {string} text
 */
export function parseMergeNote(text) {
  const size = Number(text.match(/完整文件大小：\s*(\d+)/)?.[1] ?? NaN)
  const sha256 = text.match(/^SHA-256：\s*([0-9a-f]{64})\s*$/m)?.[1] ?? null
  const parts = []
  for (const m of text.matchAll(/^(\S+\.part\d{3}) ([0-9a-f]{64})\s+\((\d+) 字节\)\s*$/gm))
    parts.push({ name: m[1], sha256: m[2], size: Number(m[3]) })
  return { size, sha256, parts }
}

/**
 * Checks a delivery's zip entries against its summary.json `files` (and, when given,
 * Dot's ledger `files`): every delivered file is listed with the same SHA-256, every
 * listed file is delivered, and only the allowed repository paths are written.
 * @param {Record<string, string>} entries repository path → SHA-256 of the extracted bytes
 * @param {{ files: Record<string, string>, templates?: string[] }} summary
 * @param {Record<string, string>} [ledger] Dot's delivered.json `files`
 * @param {Set<string>} [later] paths a later delivery of the batch replaces: the ledger holds
 *   only the last version, so these are checked against summary.json alone
 * @returns {string[]} problems
 */
export function verifyEntries(entries, summary, ledger, later = new Set()) {
  const problems = []
  for (const [rel, sha] of Object.entries(entries)) {
    if (
      !DELIVER_PREFIXES.some((p) => rel.startsWith(p)) ||
      rel.includes('..') ||
      rel.includes('\\')
    )
      problems.push(`${rel}: not a path a delivery may write`)
    const listed = summary.files?.[rel]
    if (!listed) problems.push(`${rel}: delivered but not in summary.json`)
    else if (listed !== sha) problems.push(`${rel}: SHA-256 differs from summary.json`)
    if (ledger && !later.has(rel) && ledger[rel] !== sha)
      problems.push(`${rel}: ${ledger[rel] ? 'SHA-256 differs from' : 'missing in'} Dot's ledger`)
  }
  for (const rel of Object.keys(summary.files ?? {}))
    if (!(rel in entries)) problems.push(`${rel}: in summary.json but not delivered`)
  if (summary.templates) {
    const delivered = Object.keys(entries)
      .filter((r) => r.startsWith(DELIVER_PREFIXES[0]) && r.endsWith('.json'))
      .map((r) => r.slice(DELIVER_PREFIXES[0].length, -5))
      .sort()
    const listed = [...summary.templates].sort()
    if (delivered.join('\n') !== listed.join('\n'))
      problems.push(
        `the template ids of summary.json (${listed.length}) and the delivered templates (${delivered.length}) differ`,
      )
  }
  return problems
}

/**
 * Deliveries of one batch are ordered increments: a later delivery may replace a file an
 * earlier one delivered (Dot's corrections, e.g. 013's eight corrected templates, 014's
 * author fixes, 016's role fixes). Returns the last version of every path, the paths each
 * delivery replaces, and for each delivery the paths a later one replaces.
 * @param {{ seq: number, entries: Record<string, string> }[]} deliveries in delivery order
 * @returns {{ final: Record<string, { seq: number, sha: string }>, replaced: Record<number, string[]>, later: Record<number, Set<string>> }}
 */
export function finalVersions(deliveries) {
  /** @type {Record<string, { seq: number, sha: string }>} */
  const final = {}
  /** @type {Record<number, string[]>} */
  const replaced = {}
  /** @type {Record<number, Set<string>>} */
  const later = {}
  for (const d of deliveries) {
    later[d.seq] = new Set()
    for (const [rel, sha] of Object.entries(d.entries)) {
      const prev = final[rel]
      if (prev) {
        ;(replaced[d.seq] ??= []).push(rel)
        later[prev.seq].add(rel)
      }
      final[rel] = { seq: d.seq, sha }
    }
  }
  return { final, replaced, later }
}

/**
 * The json-additions.json of several deliveries as one, key by key, a later delivery's
 * value overriding an earlier one's (never a whole file).
 * @param {Record<string, { field: string | null, entries: Record<string, unknown> }>[]} list
 */
export function combineFragments(list) {
  const out = {}
  for (const additions of list)
    for (const [rel, fragment] of Object.entries(additions)) {
      const field = fragment.field ?? null
      if (out[rel] && out[rel].field !== field)
        throw new Error(`${rel}: two deliveries add keys to another field`)
      out[rel] ??= { field, entries: {} }
      Object.assign(out[rel].entries, fragment.entries)
    }
  return out
}

/**
 * JSON as Python's json.dumps(value, sort_keys=True) writes it: ", " and ": " separators,
 * non-ASCII as \uXXXX (UTF-16 units). Dot's ledger hashes manifest values this way.
 */
function pyJson(value) {
  if (value === null) return 'null'
  if (Array.isArray(value)) return `[${value.map(pyJson).join(', ')}]`
  if (typeof value === 'object')
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${pyJson(k)}: ${pyJson(value[k])}`)
      .join(', ')}}`
  if (typeof value === 'string')
    return JSON.stringify(value).replace(
      /[\u007f-\uffff]/g,
      (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
    )
  return JSON.stringify(value)
}

/** The SHA-256 Dot's ledger (`delivered.json` `keys`) keeps for a manifest or remakes value. */
export const ledgerKeyDigest = (value) => createHash('sha256').update(pyJson(value)).digest('hex')

/**
 * Checks json-additions against the ledger's `keys` (`<file>#<key>` → digest).
 * @param {Record<string, { entries: Record<string, unknown> }>} additions
 * @param {Record<string, string>} keys
 * @returns {string[]} problems
 */
export function verifyKeys(additions, keys) {
  const problems = []
  for (const [rel, fragment] of Object.entries(additions))
    for (const [key, value] of Object.entries(fragment.entries)) {
      const want = keys[`${rel}#${key}`]
      if (!want) problems.push(`${rel}#${key}: missing in Dot's ledger`)
      else if (want !== ledgerKeyDigest(value))
        problems.push(`${rel}#${key}: differs from Dot's ledger`)
    }
  return problems
}

/**
 * What copying would do with each file: `new`, `same` (identical bytes already there) or
 * `collision` (another file with that path exists, or a template id is taken).
 * @param {Record<string, string>} incoming repository path → SHA-256
 * @param {(rel: string) => string | null} existing SHA-256 of the repository's file, or null
 */
export function planCopy(incoming, existing) {
  const plan = { new: [], same: [], collision: [] }
  for (const [rel, sha] of Object.entries(incoming).sort(([a], [b]) => a.localeCompare(b))) {
    const have = existing(rel)
    if (have === null) plan.new.push(rel)
    else if (have === sha) plan.same.push(rel)
    else plan.collision.push(rel)
  }
  return plan
}

/**
 * Adds a json-additions.json fragment to a JSON map: new keys are appended; a key with an
 * equal value is skipped; a key with a different value is a collision and nothing of the
 * fragment is written.
 * @param {object} doc the parsed file
 * @param {{ field: string | null, entries: Record<string, unknown> }} fragment
 */
export function mergeFragment(doc, fragment) {
  const target = fragment.field ? (doc[fragment.field] ??= {}) : doc
  const added = []
  const same = []
  const collisions = []
  for (const [key, value] of Object.entries(fragment.entries)) {
    if (!(key in target)) added.push(key)
    else if (JSON.stringify(target[key]) === JSON.stringify(value)) same.push(key)
    else collisions.push(key)
  }
  if (!collisions.length) for (const key of added) target[key] = fragment.entries[key]
  return { added, same, collisions }
}

const EFFORTS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'unknown']
/** Models Dot's workers run at a known effort, for an author string that lost its effort. */
export const KNOWN_EFFORT = { 'GPT 6 Astra': 'xhigh' }

/**
 * The author in the one format, `<model> <effort>` (AUTHORING.md, File & identity), from the
 * spellings earlier templates used: `GPT-6 Astra xhigh`, `gpt-6-astra xhigh`,
 * `GPT-6 Astra (configured xhigh)`, `GPT-6 Astra; copy reviewed by …`. Returns the author
 * unchanged when nothing applies; the validator judges the result.
 * @param {string} author
 */
export function normalizeAuthor(author) {
  let a = String(author).trim()
  // an effort written inside brackets, then any note after a semicolon or bracket
  const bracketEffort = a.match(/\((?:configured\s+)?([a-z]+)\)/i)?.[1]?.toLowerCase()
  a = a.replace(/\s*[;(].*$/, '').trim()
  // GPT-6 Astra, gpt-6-astra, GPT 6.1-Sol → GPT 6 Astra, GPT 6.1 Sol
  a = a.replace(
    /^gpt[\s-]*(\d+(?:\.\d+)?)[\s-]+([a-z]+)\b/i,
    (_, v, name) => `GPT ${v} ${name[0].toUpperCase()}${name.slice(1).toLowerCase()}`,
  )
  a = a.replace(/\s+/g, ' ')
  const last = a.split(' ').pop()
  if (!EFFORTS.includes(last)) {
    const effort =
      bracketEffort && EFFORTS.includes(bracketEffort) ? bracketEffort : KNOWN_EFFORT[a]
    if (effort) a = `${a} ${effort}`
  }
  return a
}

/**
 * The template's JSON text with its top-level author replaced, nothing else touched.
 * @param {string} text
 * @param {string} author
 */
export function rewriteAuthor(text, author) {
  const re = /("author"\s*:\s*)"((?:[^"\\]|\\.)*)"/
  if (!re.test(text)) return text
  const out = text.replace(re, (_, head) => `${head}${JSON.stringify(author)}`)
  const before = JSON.parse(text)
  const after = JSON.parse(out)
  if (after.author !== author) throw new Error('the first "author" key is not the template’s')
  delete before.author
  delete after.author
  if (JSON.stringify(before) !== JSON.stringify(after))
    throw new Error('rewriting the author changed more than the author')
  return out
}

/**
 * Element ids unique within each page, groups included (the validator's rule; translations
 * are keyed by page and element id). The first occurrence keeps its id; later ones become
 * `<id>-2`, `<id>-3` … skipping names the page already uses, as in 80277b39b. Only the id
 * values change in the text.
 * @param {string} text a template's JSON text
 * @returns {{ text: string, renamed: number }}
 */
export function uniqueElementIds(text) {
  const t = JSON.parse(text)
  // every object with an id, in document order, and the new id of the elements to rename
  const order = []
  const visitAny = (v) => {
    if (Array.isArray(v)) v.forEach(visitAny)
    else if (v && typeof v === 'object') {
      if (typeof v.id === 'string') order.push(v)
      for (const k of Object.keys(v)) visitAny(v[k])
    }
  }
  visitAny(t)
  const rename = new Map()
  for (const page of t.pages ?? []) {
    const all = []
    const collect = (els) => {
      for (const el of els ?? []) {
        if (typeof el?.id === 'string') all.push(el)
        if (el?.type === 'group') collect(el.children)
      }
    }
    collect(page.elements)
    const taken = new Set(all.map((el) => el.id))
    const seen = new Set()
    for (const el of all) {
      if (!seen.has(el.id)) {
        seen.add(el.id)
        continue
      }
      let n = 2
      while (taken.has(`${el.id}-${n}`)) n++
      const id = `${el.id}-${n}`
      taken.add(id)
      rename.set(el, id)
    }
  }
  if (!rename.size) return { text, renamed: 0 }
  const re = /("id"\s*:\s*)"((?:[^"\\]|\\.)*)"/g
  let i = 0
  const out = text.replace(re, (m, head) => {
    const obj = order[i++]
    return rename.has(obj) ? `${head}${JSON.stringify(rename.get(obj))}` : m
  })
  if (i !== order.length) throw new Error('the "id" keys of the text and the template differ')
  for (const [el, id] of rename) el.id = id
  if (JSON.stringify(JSON.parse(out)) !== JSON.stringify(t))
    throw new Error('renaming ids changed more than the ids')
  return { text: out, renamed: rename.size }
}

/**
 * The two sections of Dot's delivery report that list what is still owed (the addendum of
 * 2026-10-20): "picture subjects", one `asset<TAB>subject` per line, and "not fully
 * restylable", one * `template id` and a reason per line. A section runs until the next heading-like line.
 * @param {string} text
 * @param {{ ids?: Set<string>, assets?: Set<string> }} [known] restrict to these names
 */
export function parseReportSections(text, known = {}) {
  const subjects = []
  const notRestylable = []
  let section = null
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    if (/配图主题/.test(line) && line.length < 40) {
      section = 'subjects'
      continue
    }
    if (/未完全可换风格/.test(line) && line.length < 40) {
      section = 'restyle'
      continue
    }
    // the count and format line under a heading ("138 entries; one per line: …" in Chinese) does not end the section
    if (section && /^共\s*\d+\s*条/.test(line)) continue
    const cleaned = line.replace(/^[-*•·\d.)、\s]+(?=[a-z0-9])/i, '')
    const m = cleaned.match(/^([a-z0-9][a-z0-9._-]*)(?:\t+|\s*[:：|]\s*|\s+)(.+)$/i)
    if (!m) {
      // a line that is not an entry ends the section (a new heading or a sentence)
      if (section && !/^[a-z0-9]/i.test(cleaned)) section = null
      continue
    }
    const [, name, rest] = m
    if (section === 'subjects') {
      const asset = /\.[a-z0-9]+$/i.test(name) ? name : `${name}.webp`
      if (!known.assets || known.assets.has(asset)) subjects.push([asset, rest.trim()])
    } else if (section === 'restyle') {
      if (!known.ids || known.ids.has(name)) notRestylable.push([name, rest.trim()])
    }
  }
  return { subjects, notRestylable }
}

/** Every element of a page tree, with whether a group above it carries a `deco` kind. */
function* walk(elements, covered = false) {
  for (const el of elements ?? []) {
    yield { el, covered }
    if (el.type === 'group') yield* walk(el.children, covered || !!el.deco)
  }
}

/** An open path: it does not end in Z, so it draws a line rather than a filled outline. */
const openPath = (path) => typeof path === 'string' && !/z\s*$/i.test(path.trim())
const transparent = (fill) =>
  fill === undefined ||
  fill === 'transparent' ||
  fill === 'none' ||
  fill === '' ||
  (typeof fill === 'string' && /^#[0-9a-f]{6}00$/i.test(fill))

/**
 * Hand-drawn lines drawn as paths (AUTHORING.md, Restylable templates rule 7): a shape with
 * an open `path` of at least `minCommands` drawing commands (a wobble, not a plain curve; a
 * timeline's S-curve has three or four), a stroke, no fill and no `strokeKind`, outside any
 * role. No tool turns them into native drawn lines yet; they are listed for the author.
 * @param {{ pages: { id: string, elements: any[] }[] }} template
 */
export function pathLines(template, minCommands = 6) {
  const out = []
  for (const [i, page] of template.pages.entries()) {
    const visit = (elements, inRole) => {
      for (const el of elements ?? []) {
        const role = inRole || !!el.role
        if (
          !role &&
          el.type === 'shape' &&
          openPath(el.path) &&
          el.stroke &&
          el.stroke !== 'transparent' &&
          (el.strokeWidth ?? 1) > 0 &&
          transparent(el.fill) &&
          !el.strokeKind &&
          el.deco !== 'drawing' &&
          (el.path.match(/[a-y]/gi) ?? []).length >= minCommands
        )
          out.push({ page: i + 1, id: el.id })
        if (el.type === 'group') visit(el.children, role)
      }
    }
    visit(page.elements, false)
  }
  return out
}

/**
 * Colours of fills (gradient stops too), strokes and text that the palette does not list
 * (AUTHORING.md, Restylable templates rule 4; pictures are exempt), in the case the palette
 * uses, alpha dropped, in order of first use.
 * @param {{ palette?: string[], pages: { background?: unknown, elements: any[] }[] }} template
 */
export function paletteGaps(template) {
  const have = new Set((template.palette ?? []).map((c) => String(c).slice(0, 7).toLowerCase()))
  const upper = (template.palette ?? []).some((c) => /[A-F]/.test(c))
  const out = []
  const add = (c) => {
    if (typeof c !== 'string' || !/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(c)) return
    const hex = c.slice(0, 7).toLowerCase()
    if (have.has(hex)) return
    have.add(hex)
    out.push(upper ? hex.toUpperCase() : hex)
  }
  const fill = (f) => {
    if (typeof f === 'string') add(f)
    else if (f && typeof f === 'object') for (const s of f.stops ?? []) add(s.color)
  }
  for (const page of template.pages) {
    fill(page.background)
    for (const { el } of walk(page.elements)) {
      if (el.type === 'image') continue
      fill(el.fill)
      add(el.stroke)
      add(el.color)
      for (const r of el.runs ?? []) add(r.color)
    }
  }
  return out
}

/**
 * The palette with every missing colour appended (`paletteGaps`), however long that makes
 * it, or null when nothing is missing.
 * @param {{ palette?: string[], pages: { background?: unknown, elements: any[] }[] }} template
 * @returns {string[] | null}
 */
export function completedPalette(template) {
  const gaps = paletteGaps(template)
  return gaps.length ? [...(template.palette ?? []), ...gaps] : null
}

/**
 * Decoration left without a kind: elements without `role` or `deco`, not under a group
 * that has a kind, other than groups (a group holding content is not decoration).
 * @param {{ pages: { elements: any[] }[] }} template
 */
export function decoGaps(template) {
  const out = []
  for (const [i, page] of template.pages.entries())
    for (const { el, covered } of walk(page.elements))
      if (!el.role && !el.deco && !covered && el.type !== 'group' && !hasRoleInside(el))
        out.push({ page: i + 1, id: el.id })
  return out
}
const hasRoleInside = (el) =>
  el.type === 'group' && el.children?.some((c) => c.role || hasRoleInside(c))

/** Pictures a template shows from the asset library (`asset:<name>`), in page order. */
export function templateAssets(template) {
  const names = new Set()
  for (const page of template.pages)
    for (const { el } of walk(page.elements))
      if (typeof el.src === 'string' && el.src.startsWith('asset:')) names.add(el.src.slice(6))
  return [...names]
}

/** A generated picture's prompt names its subject (AUTHORING.md, Restylable templates rule 6). */
export const hasSubject = (prompt) => /\bSubject\s*:/i.test(prompt ?? '')

/**
 * Words that suggest decoration or texture painted into a picture (a frame, a border, an
 * ornament, paper grain), in prompt sentences that are not negations ("No lettering…").
 * A hint for review, never a verdict.
 */
const BAKED =
  /\b(decorative (?:border|frame)|ornamental (?:border|frame)|(?:painted|printed|drawn) (?:border|frame)|border of [a-z]+|ornaments?|filigree|corner (?:motif|piece|ornament)s?|paper (?:grain|texture)|grainy? texture|texture overlay|torn(?:-paper)? edges?|deckled? edges?|vignette)\b/i
export function bakedHints(prompt) {
  if (!prompt) return []
  const hits = new Set()
  for (const sentence of prompt.split(/(?<=[.!?\n])\s+/)) {
    if (/^\s*(no|never|without|avoid|do not|don't)\b/i.test(sentence)) continue
    for (const m of sentence.matchAll(new RegExp(BAKED.source, 'gi'))) hits.add(m[1].toLowerCase())
  }
  return [...hits]
}

/**
 * Templates for the render review of roles: about 2 % of the delivery (10–40), spread over
 * categories, the same on every run.
 * @param {{ id: string, category: string }[]} templates
 */
export function rolesSample(templates, share = 0.02) {
  const want = Math.max(10, Math.min(40, Math.round(templates.length * share)))
  const byCat = new Map()
  for (const t of [...templates].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!byCat.has(t.category)) byCat.set(t.category, [])
    byCat.get(t.category).push(t.id)
  }
  // round robin over categories, the largest first; within one, every n-th id
  const lists = [...byCat.values()]
    .sort((a, b) => b.length - a.length)
    .map((list) => {
      const n = Math.max(1, Math.round(list.length / Math.ceil(want / byCat.size)))
      return [...list.filter((_, i) => i % n === 0), ...list.filter((_, i) => i % n !== 0)]
    })
  const out = []
  for (let i = 0; out.length < want; i++) {
    let any = false
    for (const list of lists)
      if (i < list.length && out.length < want) {
        out.push(list[i])
        any = true
      }
    if (!any) break
  }
  return out
}
