// SPDX-License-Identifier: MIT
/**
 * Pure helpers of tools/import-delivery.mjs (IMPORT.md): delivery file names and merge
 * notes, the delivery's own SHA-256 list, what may be copied, the author format, the
 * delivery report's sections and the checks that tell an old-standard template from a
 * restylable one. No file system access here, so the tests can drive every rule.
 */
import { createHash } from 'node:crypto'
import { parseWithOffsets } from './infer-roles-core.mjs'
import { mapFont, needsFont, textElements } from '../scripts/translations-core.mjs'
import {
  currentI18nSource,
  currentSource,
  i18nKeys,
  i18nLangs,
} from '../scripts/translation-sources.mjs'

/*
 * A delivery's label: the numbered form `NNN` (deliveries 001–019) or a series label `A01`,
 * `B01`, `C01`, `D01`, `E01`, `G01`, `N01`, `O01` (packages A to E, G, N and O; gladoffice_delta.py writes `<series><NN>`).
 */
/** A delivery zip as gladoffice_delta.py names it: gladoffice-templates-delta-<label>-<stamp>.zip */
export const DELIVERY_ZIP = /^gladoffice-templates-delta-([A-EGNO]\d{2,}|\d{3,})-[\w-]+\.zip$/
/** One of its parts: <zip>.partNNN */
export const DELIVERY_PART =
  /^(gladoffice-templates-delta-(?:[A-EGNO]\d{2,}|\d{3,})-[\w-]+\.zip)\.part(\d{3})$/
/** Its merge note: <zip without .zip>- plus "merge note" in Chinese, .txt (MERGE_NOTE) */
export const MERGE_NOTE =
  /^(gladoffice-templates-delta-(?:[A-EGNO]\d{2,}|\d{3,})-[\w-]+)-合并说明\.txt$/

/**
 * A label's series ('' for the numbered form, else A to E, G, N or O) and number.
 * @param {string} label
 */
export function parseLabel(label) {
  const m = /^([A-EGNO]?)(\d+)$/.exec(label)
  if (!m) throw new Error(`not a delivery label: ${label}`)
  return { label, series: m[1], seq: Number(m[2]) }
}

/** Delivery order: the numbered deliveries first, then series A, B, C, D, E, G, N and O, each by number. */
export function compareLabels(a, b) {
  const x = parseLabel(a)
  const y = parseLabel(b)
  return x.series.localeCompare(y.series) || x.seq - y.seq
}

/**
 * Whether summary.json names this delivery: `"delivery": "A01"` (with `"series": "A"`), or
 * the number of a numbered delivery (`12` or `"012"`).
 * @param {{ delivery?: unknown, series?: unknown, packageType?: unknown }} summary
 * @param {string} label
 */
export function summaryNamesDelivery(summary, label) {
  if (summary.delivery === undefined) return true
  const { series, seq } = parseLabel(label)
  if (!series) return Number(summary.delivery) === seq
  // a consolidated package (one zip replaying O01-O20) is staged under the first label
  if (summary.packageType === 'consolidated')
    return String(summary.delivery).startsWith(`${label}-`) && summary.series === series
  return (
    String(summary.delivery) === label &&
    (summary.series === undefined || summary.series === series)
  )
}

/** Dot's delivery report (a Chinese-named .txt) or a consolidated package's final report (.md) */
export const isReportFile = (name) =>
  (name.startsWith('交付报告') && name.endsWith('.txt')) ||
  (name.startsWith('最终报告') && name.endsWith('.md'))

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
 * Groups file names (no directories) into deliveries: { label, series, seq, zip, parts,
 * note }, in delivery order (`compareLabels`). A delivery is a whole zip, or parts with their
 * merge note.
 * @param {string[]} names
 */
export function groupDeliveryFiles(names) {
  const byZip = new Map()
  const get = (zip) => {
    if (!byZip.has(zip)) {
      const label = zip.match(/^gladoffice-templates-delta-([A-EGNO]?\d+)-/)[1]
      byZip.set(zip, { ...parseLabel(label), zip, whole: false, parts: [], note: null })
    }
    return byZip.get(zip)
  }
  for (const name of names) {
    let m
    if (DELIVERY_ZIP.test(name)) get(name).whole = true
    else if ((m = name.match(DELIVERY_PART))) get(m[1]).parts.push(name)
    else if ((m = name.match(MERGE_NOTE))) get(`${m[1]}.zip`).note = name
  }
  const out = [...byZip.values()].sort(
    (a, b) => compareLabels(a.label, b.label) || a.zip.localeCompare(b.zip),
  )
  for (const d of out) d.parts.sort()
  const labels = out.map((d) => d.label)
  const dup = labels.find((s, i) => labels.indexOf(s) !== i)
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
 * author fixes, 016's role fixes; a later A delivery may redo a relaid template). Returns
 * the last version of every path, the paths each delivery replaces, and for each delivery
 * the paths a later one replaces, all by delivery label.
 * @param {{ label: string, entries: Record<string, string> }[]} deliveries in delivery order
 * @returns {{ final: Record<string, { label: string, sha: string }>, replaced: Record<string, string[]>, later: Record<string, Set<string>> }}
 */
export function finalVersions(deliveries) {
  /** @type {Record<string, { label: string, sha: string }>} */
  const final = {}
  /** @type {Record<string, string[]>} */
  const replaced = {}
  /** @type {Record<string, Set<string>>} */
  const later = {}
  for (const d of deliveries) {
    later[d.label] = new Set()
    for (const [rel, sha] of Object.entries(d.entries)) {
      const prev = final[rel]
      if (prev) {
        ;(replaced[d.label] ??= []).push(rel)
        later[prev.label].add(rel)
      }
      final[rel] = { label: d.label, sha }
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
  /** @type {Record<string, { field: string | null, entries: Record<string, unknown> }>} */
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
  /** @type {{ new: string[], same: string[], collision: string[] }} */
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
  const last = /** @type {string} */ (a.split(' ').pop())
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

/** The report heading "not fully restylable style" (until 019) or "… design" (packages A, B) */
const RESTYLE_HEADING = /未完全可换(?:风格|设计)/
/** The report heading "cut-outs for Tom" (packages A, B) */
const CUTOUT_HEADING = /需要\s*Tom\s*抠图/i
const PICTURE_NAME = /\.(webp|png|jpe?g|avif|svg)$/i

/**
 * The sections of Dot's delivery report that list what is still owed (the addendum of
 * 2026-10-20 and packages A and B): "picture subjects", one `asset<TAB>subject` per line;
 * "not fully restylable" (named "... style" until delivery 019, "... design" from package A
 * on; RESTYLE_HEADING), one template id per line, with or without a reason; and "cut-outs
 * for Tom" (CUTOUT_HEADING),
 * one picture per line with its template, page and element. A section runs until the next
 * heading-like line.
 * @param {string} text
 * @param {{ ids?: Set<string>, assets?: Set<string> }} [known] restrict to these names
 */
export function parseReportSections(text, known = {}) {
  /** @type {[string, string][]} */
  const subjects = []
  /** @type {[string, string][]} */
  const notRestylable = []
  /** @type {{ template: string, page: string | null, element: string | null, picture: string | null, line: string }[]} */
  const cutouts = []
  let section = null
  // entries read in the current section: an introductory sentence before the first one
  // does not end a "not fully restylable" section (D01)
  let entries = 0
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    // a short line, or one that starts with the heading (D02's has a long parenthesis)
    if (line.length < 40 || /^(?:配图主题|未完全可换|需要\s*Tom\s*抠图)/i.test(line)) {
      const heading = /配图主题/.test(line)
        ? 'subjects'
        : RESTYLE_HEADING.test(line)
          ? 'restyle'
          : CUTOUT_HEADING.test(line)
            ? 'cutouts'
            : null
      if (heading) {
        section = heading
        entries = 0
        continue
      }
    }
    // the count and format line under a heading ("138 entries; one per line: …" in Chinese) does not end the section
    if (section && /^共\s*\d+\s*条/.test(line)) continue
    const cleaned = line.replace(/^[-*•·\d.)、\s]+(?=[a-z0-9])/i, '')
    if (section === 'cutouts') {
      const entry = cutoutEntry(cleaned, known)
      if (entry) cutouts.push({ ...entry, line })
      // a line without a template ends the section (a new heading or a sentence)
      else if (!/^[a-z0-9]/i.test(cleaned)) section = null
      continue
    }
    const bare = cleaned.match(/^[a-z0-9][a-z0-9._-]*$/i)
    if (section === 'restyle' && bare) {
      entries++
      if (!known.ids || known.ids.has(bare[0])) notRestylable.push([bare[0], ''])
      continue
    }
    const m = cleaned.match(/^([a-z0-9][a-z0-9._-]*)(?:\t+|\s*[:：|]\s*|\s+)(.+)$/i)
    if (!m) {
      // a line that is not an entry ends the section (a new heading or a sentence)
      if (section === 'restyle' && entries === 0) continue
      if (section && !/^[a-z0-9]/i.test(cleaned)) section = null
      continue
    }
    entries++
    const [, name, rest] = m
    if (section === 'subjects') {
      const asset = /\.[a-z0-9]+$/i.test(name) ? name : `${name}.webp`
      if (!known.assets || known.assets.has(asset)) subjects.push([asset, rest.trim()])
    } else if (section === 'restyle') {
      if (!known.ids || known.ids.has(name)) notRestylable.push([name, rest.trim()])
    }
  }
  return { subjects, notRestylable, cutouts }
}

/**
 * One line of "cut-outs for Tom": the picture (a file name), the template (a known id, else the
 * first name) and, after the template, the page and the element, in any separator (tab,
 * `|`, `/`, comma, colon, Chinese punctuation). Words that are not names are skipped.
 */
function cutoutEntry(line, known) {
  const names = line
    .split(/[\s|/,，;；:：、()（）[\]【】<>《》"'“”]+/)
    .filter((w) => /^[a-z0-9][\w.-]*$/i.test(w))
  const picture = names.find((w) => PICTURE_NAME.test(w) || known.assets?.has(w)) ?? null
  const rest = names.filter((w) => w !== picture)
  const at = rest.findIndex((w) =>
    known.ids ? known.ids.has(w) : /^[a-z]+(?:-[a-z0-9]+)+$/.test(w) && !PICTURE_NAME.test(w),
  )
  if (at < 0) return null
  const [template, page = null, element = null] = rest.slice(at)
  return { template, page, element, picture }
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
      // a section's page colour (docs/spec/motion.md, 9.11, scroll-theme)
      for (const a of [el.animation, ...(el.animations ?? [])])
        if (a?.effect === 'scroll-theme') add(a.params?.color)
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

// ---------------------------------------------------------------- relaid templates (package A)

/** Equal JSON values, object keys in any order (Python's `==` on parsed JSON). */
export function sameJson(a, b) {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a)) return a.length === b.length && a.every((v, i) => sameJson(v, b[i]))
  const ka = Object.keys(a)
  return ka.length === Object.keys(b).length && ka.every((k) => k in b && sameJson(a[k], b[k]))
}

/** Top-level fields a relayout may change besides its pages (gladoffice_delta.py RELAYOUT_MAY_CHANGE). */
export const RELAYOUT_FIELDS = ['looks', 'palette']

/** element id → text of every text element of a page tree, groups included */
function pageTexts(elements, out = new Map()) {
  for (const el of elements ?? []) {
    if (typeof el?.text === 'string') out.set(el.id, el.text)
    pageTexts(el?.children, out)
  }
  return out
}

/** The pictures a page shows, a cut-out counted as the picture it was cut from. */
function pagePictures(page, manifest) {
  const out = new Set()
  for (const m of JSON.stringify(page).matchAll(/asset:([^"\s)]+)/g)) {
    const meta = manifest[m[1]] ?? {}
    out.add(meta.method === 'cutout' && meta.derivedFrom ? meta.derivedFrom : m[1])
  }
  return out
}

/**
 * Dot's relayout rules, checked again on our side (gladoffice_delta.py relayout_problems):
 * only listed pages change; page ids and their order stay; on a changed page every text
 * keeps its element id, the speaker notes stay and every picture is still shown (or a
 * cut-out of it); no top-level field changes but `looks` and `palette`.
 * @param {any} base the template at Dot's base commit
 * @param {any} next Dot's relaid template
 * @param {string[]} pages the page ids the relayout list allows
 * @param {Record<string, any>} manifest picture records (cut-outs included)
 * @returns {{ problems: string[], changed: string[] }}
 */
export function relayoutProblems(base, next, pages, manifest) {
  const problems = []
  for (const k of [...new Set([...Object.keys(base), ...Object.keys(next)])].sort())
    if (k !== 'pages' && !RELAYOUT_FIELDS.includes(k) && !sameJson(base[k], next[k]))
      problems.push(
        `field "${k}" changed (a relayout changes only the listed pages, looks and palette)`,
      )
  const oldPages = base.pages ?? []
  const newPages = next.pages ?? []
  if (oldPages.map((p) => p.id).join('\n') !== newPages.map((p) => p.id).join('\n')) {
    problems.push('page ids or their order changed')
    return { problems, changed: [] }
  }
  const changed = []
  for (const [i, old] of oldPages.entries()) {
    const now = newPages[i]
    if (sameJson(old, now)) continue
    changed.push(old.id)
    if (!pages.includes(old.id)) {
      problems.push(`page ${old.id} changed but is not in the relayout list`)
      continue
    }
    const a = pageTexts(old.elements)
    const b = pageTexts(now.elements)
    const lost = [...a].filter(([id, text]) => b.get(id) !== text).map(([id]) => id)
    const extra = [...b.keys()].filter((id) => !a.has(id))
    if (lost.length || extra.length)
      problems.push(
        `page ${old.id}: texts or text element ids changed${lost.length ? ` (changed or gone: ${lost.slice(0, 5).join(', ')})` : ''}${extra.length ? ` (new: ${extra.slice(0, 5).join(', ')})` : ''}`,
      )
    if (!sameJson(old.notes, now.notes)) problems.push(`page ${old.id}: speaker notes changed`)
    const shown = pagePictures(now, manifest)
    const gone = [...pagePictures(old, manifest)].filter((n) => !shown.has(n)).sort()
    if (gone.length)
      problems.push(
        `page ${old.id}: pictures no longer shown (keep each one, or a cut-out of it): ${gone.slice(0, 5).join(', ')}`,
      )
  }
  return { problems, changed }
}

/**
 * Checks the relaid templates of one delivery (relayout/files) against relayout/relayout.json,
 * summary.json (`relayout`, `relayoutTemplates`), notes/relayout-ids.txt, the relayout list
 * and, when given, Dot's ledger.
 * @param {Record<string, string>} entries repository path → SHA-256 of the extracted bytes
 * @param {Record<string, { template: string, baseSha256: string, sha256: string, pagesChanged: string[] }>} relayout relayout/relayout.json
 * @param {{ relayout?: object, relayoutTemplates?: string[] }} summary
 * @param {string[] | null} ids notes/relayout-ids.txt
 * @param {Map<string, string[]>} list template id → the page ids the relayout list allows
 * @param {Record<string, string>} [ledger] Dot's delivered.json `files`
 * @param {Set<string>} [later] paths a later delivery of the batch replaces
 * @returns {string[]} problems
 */
export function verifyRelayout(entries, relayout, summary, ids, list, ledger, later = new Set()) {
  const problems = []
  const T = DELIVER_PREFIXES[0]
  if (!sameJson(relayout, summary.relayout ?? {}))
    problems.push('relayout/relayout.json and summary.json `relayout` differ')
  const listedIds = new Set(ids ?? [])
  const summaryIds = new Set(summary.relayoutTemplates ?? [])
  for (const [rel, sha] of Object.entries(entries)) {
    if (!rel.startsWith(T) || !rel.endsWith('.json') || rel.includes('..') || rel.includes('\\')) {
      problems.push(`${rel}: not a template a relayout may change`)
      continue
    }
    const id = rel.slice(T.length, -5)
    const info = relayout[rel]
    if (!info) {
      problems.push(`${rel}: delivered but not in relayout/relayout.json`)
      continue
    }
    if (info.sha256 !== sha) problems.push(`${rel}: SHA-256 differs from relayout/relayout.json`)
    if (info.template !== id) problems.push(`${rel}: relayout.json names template ${info.template}`)
    if (!listedIds.has(id)) problems.push(`${rel}: not in notes/relayout-ids.txt`)
    if (!summaryIds.has(id)) problems.push(`${rel}: not in summary.json relayoutTemplates`)
    const allowed = list.get(id)
    if (!allowed) problems.push(`${rel}: ${id} is not in the relayout list`)
    else {
      const changed = info.pagesChanged ?? []
      if (!changed.length) problems.push(`${rel}: no page changed`)
      const unlisted = changed.filter((p) => !allowed.includes(p))
      if (unlisted.length)
        problems.push(`${rel}: pages ${unlisted.join(', ')} are not in the relayout list`)
    }
    if (ledger && !later.has(rel) && ledger[rel] !== sha)
      problems.push(`${rel}: ${ledger[rel] ? 'SHA-256 differs from' : 'missing in'} Dot's ledger`)
  }
  for (const rel of Object.keys(relayout))
    if (!(rel in entries)) problems.push(`${rel}: in relayout/relayout.json but not delivered`)
  const delivered = Object.keys(entries)
    .map((r) => r.slice(T.length, -5))
    .sort()
  for (const [name, set] of /** @type {[string, Set<string>][]} */ ([
    ['notes/relayout-ids.txt', listedIds],
    ['summary.json relayoutTemplates', summaryIds],
  ]))
    if ([...set].sort().join('\n') !== delivered.join('\n'))
      problems.push(`${name} (${set.size}) and the relaid templates (${delivered.length}) differ`)
  return problems
}

const indentAt = (text, pos) => {
  const lineStart = text.lastIndexOf('\n', pos - 1) + 1
  const lead = text.slice(lineStart, pos)
  return /^[ \t]*$/.test(lead) ? lead : null
}

/** `snippet` (a value cut from a file where it started at indent `from`) for indent `to`. */
const reindent = (snippet, from, to) =>
  from === null || to === null || from === to
    ? snippet
    : snippet.replace(/\n([ \t]*)/g, (_, lead) =>
        lead.startsWith(from) ? `\n${to}${lead.slice(from.length)}` : `\n${lead}`,
      )

const applyTextEdits = (text, edits) => {
  let out = text
  for (const e of [...edits].sort((a, b) => b.pos - a.pos))
    out = out.slice(0, e.pos) + e.str + out.slice(e.end ?? e.pos)
  return out
}

/** Motion fields of a page and of its elements (IMPORT.md, Relaid templates) */
const PAGE_MOTION = ['transition', 'camera', 'advanceAfter']
const ELEMENT_MOTION = ['animation', 'animations', 'link']

/** a page without its motion fields */
function withoutMotion(page) {
  const strip = (el) => {
    const out = { ...el }
    for (const k of ELEMENT_MOTION) delete out[k]
    if (Array.isArray(el.children)) out.children = el.children.map(strip)
    return out
  }
  const out = { ...page, elements: (page.elements ?? []).map(strip) }
  for (const k of PAGE_MOTION) delete out[k]
  return out
}

/** element id → element, groups included; null when an id repeats */
function elementsById(page) {
  const map = new Map()
  let repeated = false
  const visit = (els) => {
    for (const el of els ?? []) {
      if (map.has(el.id)) repeated = true
      map.set(el.id, el)
      visit(el.children)
    }
  }
  visit(page.elements)
  return repeated ? null : map
}

/**
 * Dot's relaid page with our motion put back on it, when ours changed the page only in its
 * motion since the base (IMPORT.md, Relaid templates): the page's transition, camera and
 * time, and each element's animations and link, by element id. Null when ours changed more,
 * or a motion field both sides changed differently, or an element is not found.
 */
export function graftMotion(base, theirs, ours) {
  if (!sameJson(withoutMotion(base), withoutMotion(ours))) return null
  const out = structuredClone(theirs)
  let clash = false
  // ours' value where ours changed it, else Dot's
  const pick = (b, t, o) => {
    if (sameJson(o, b)) return t
    if (!sameJson(t, b) && !sameJson(t, o)) clash = true
    return o
  }
  const set = (obj, k, v) => {
    if (v === undefined) delete obj[k]
    else obj[k] = v
  }
  for (const k of PAGE_MOTION) set(out, k, pick(base[k], theirs[k], ours[k]))
  const b = elementsById(base)
  const o = elementsById(ours)
  const t = elementsById(out)
  if (!b || !o || !t) return null
  for (const [id, oEl] of o) {
    const bEl = b.get(id)
    for (const k of ELEMENT_MOTION) {
      if (sameJson(oEl[k], bEl?.[k])) continue
      const tEl = t.get(id)
      if (!tEl) return null
      set(tEl, k, pick(bEl?.[k], tEl[k], oEl[k]))
    }
  }
  return clash ? null : out
}

/**
 * Three-way merge of a relaid template, page by page (base: the template at Dot's base
 * commit; theirs: Dot's; ours: the repository's). Dot's pages in `pagesChanged`, and Dot's
 * `looks` and `palette`, are taken where ours still equals the base; ours is kept everywhere
 * else. Anything Dot changed that ours changed too is a conflict, and then nothing is
 * written. The result is ours' text with Dot's page and field texts put in.
 * @param {{ baseText: string, theirsText: string, oursText: string, pagesChanged: string[] }} input
 * @returns {{ text: string | null, took: string[], conflicts: string[] }}
 */
export function mergeRelayout({ baseText, theirsText, oursText, pagesChanged }) {
  const base = JSON.parse(baseText)
  const theirs = JSON.parse(theirsText)
  const ours = JSON.parse(oursText)
  const oursRoot = parseWithOffsets(oursText)
  const theirsRoot = parseWithOffsets(theirsText)
  const oursPages = memberOf(oursRoot, 'pages')?.value.items ?? []
  const theirsPages = memberOf(theirsRoot, 'pages')?.value.items ?? []
  const want = structuredClone(ours)
  const took = []
  const conflicts = []
  const edits = []
  // Dot's text where both files indent alike, else Dot's value in ours' indentation
  const unit = (text, root) => (root.members[0] ? indentAt(text, root.members[0].keyStart) : null)
  const oursUnit = unit(oursText, oursRoot)
  const alike = oursUnit === unit(theirsText, theirsRoot)
  /** Dot's value `node` (parsed: `value`), from a line indented `from`, for a line indented `to` */
  const put = (node, value, from, to) =>
    alike
      ? reindent(theirsText.slice(node.start, node.end), from, to)
      : JSON.stringify(value, null, oursUnit ?? undefined).replace(/\n/g, `\n${to ?? ''}`)
  for (const pid of pagesChanged) {
    const b = base.pages.findIndex((p) => p.id === pid)
    const t = theirs.pages.findIndex((p) => p.id === pid)
    const o = ours.pages.findIndex((p) => p.id === pid)
    if (b < 0 || t < 0) conflicts.push(`page ${pid}: not in the base or in Dot's template`)
    else if (o < 0) conflicts.push(`page ${pid}: no longer in our template`)
    else if (sameJson(ours.pages[o], theirs.pages[t])) continue
    else if (!sameJson(ours.pages[o], base.pages[b])) {
      // ours changed only the page's motion: Dot's page with our motion on it
      const grafted = graftMotion(base.pages[b], theirs.pages[t], ours.pages[o])
      if (!grafted) conflicts.push(`page ${pid}: changed on our side since the base`)
      else {
        const node = oursPages[o]
        const to = indentAt(oursText, node.start)
        edits.push({
          pos: node.start,
          end: node.end,
          str: JSON.stringify(grafted, null, oursUnit ?? 2).replace(/\n/g, `\n${to ?? ''}`),
        })
        want.pages[o] = grafted
        took.push(`page ${pid} (our motion kept)`)
      }
    } else {
      const node = oursPages[o]
      edits.push({
        pos: node.start,
        end: node.end,
        str: put(
          theirsPages[t],
          theirs.pages[t],
          indentAt(theirsText, theirsPages[t].start),
          indentAt(oursText, node.start),
        ),
      })
      want.pages[o] = theirs.pages[t]
      took.push(`page ${pid}`)
    }
  }
  for (const field of RELAYOUT_FIELDS) {
    if (sameJson(theirs[field], base[field]) || sameJson(ours[field], theirs[field])) continue
    if (!sameJson(ours[field], base[field])) {
      conflicts.push(`${field}: changed on our side since the base`)
      continue
    }
    const o = memberOf(oursRoot, field)
    const t = memberOf(theirsRoot, field)
    if (o && t)
      edits.push({
        pos: o.value.start,
        end: o.value.end,
        str: put(
          t.value,
          theirs[field],
          indentAt(theirsText, t.keyStart),
          indentAt(oursText, o.keyStart),
        ),
      })
    else if (o) {
      // Dot dropped the field: remove the member and the separator before (or after) it
      const i = oursRoot.members.indexOf(o)
      const prev = oursRoot.members[i - 1]
      const next = oursRoot.members[i + 1]
      edits.push(
        prev
          ? { pos: prev.value.end, end: o.value.end, str: '' }
          : { pos: o.keyStart, end: next.keyStart, str: '' },
      )
    } else {
      // a field ours lacks: after the member it follows in Dot's file, else last
      const ti = theirsRoot.members.indexOf(t)
      const after = theirsRoot.members
        .slice(0, ti)
        .reverse()
        .map((m) => memberOf(oursRoot, m.key))
        .find(Boolean)
      const anchor = after ?? oursRoot.members.at(-1)
      const ai = oursRoot.members.indexOf(anchor)
      const near = oursRoot.members[ai + 1] ?? oursRoot.members[ai - 1]
      const sep = near
        ? ai + 1 < oursRoot.members.length
          ? oursText.slice(anchor.value.end, near.keyStart)
          : oursText.slice(near.value.end, anchor.keyStart)
        : ', '
      const colon = oursText.slice(anchor.keyEnd, anchor.valueStart)
      const value = put(
        t.value,
        theirs[field],
        indentAt(theirsText, t.keyStart),
        indentAt(oursText, anchor.keyStart),
      )
      edits.push({ pos: anchor.value.end, str: `${sep}${JSON.stringify(field)}${colon}${value}` })
    }
    if (field in theirs) want[field] = theirs[field]
    else delete want[field]
    took.push(field)
  }
  if (conflicts.length) return { text: null, took: [], conflicts }
  let text = applyTextEdits(oursText, edits)
  // the text edits must give exactly the merged template; else write it out whole
  if (!sameJson(JSON.parse(text), want)) text = `${JSON.stringify(want, null, 2)}\n`
  return { text, took, conflicts }
}

const memberOf = (obj, key) =>
  obj?.type === 'object' ? obj.members.find((m) => m.key === key) : undefined

/**
 * A JSON map's text with `entries` added, every other line kept: a cut-out record goes right
 * after its original's (IMAGES.md §13; after the cut-outs of the same original this call
 * already placed, in their order), any other record at the end. Values are written in the
 * file's own indentation.
 * @param {string} text the file
 * @param {string | null} field the map's member of the top-level object (`assets`), or null for the top level
 * @param {Record<string, unknown>} entries new keys only
 * @param {(key: string, value: any) => string | null | undefined} [anchorOf] the key to follow
 */
export function insertEntries(
  text,
  field,
  entries,
  anchorOf = (_, v) => (v?.method === 'cutout' ? v.derivedFrom : null),
) {
  const keys = Object.keys(entries)
  if (!keys.length) return text
  const doc = JSON.parse(text)
  const target = field ? doc[field] : doc
  const root = parseWithOffsets(text)
  const obj = field ? memberOf(root, field)?.value : root
  if (!obj || obj.type !== 'object' || !obj.members.length) {
    Object.assign(target ?? (doc[/** @type {string} */ (field)] = {}), entries)
    return `${JSON.stringify(doc, null, 2)}\n`
  }
  // the existing member each new key follows (its group), in order within the group
  const groups = new Map()
  const groupOf = new Map()
  const chainEnd = new Map()
  const last = obj.members.at(-1).key
  for (const key of keys) {
    if (key in target) throw new Error(`${key} is already in the map`)
    const want = anchorOf(key, entries[key])
    if (want && groupOf.has(want)) {
      // after a key this call places, and after the keys already following it
      const list = groups.get(groupOf.get(want))
      list.splice(list.indexOf(chainEnd.get(want) ?? want) + 1, 0, key)
      chainEnd.set(want, key)
      groupOf.set(key, groupOf.get(want))
      continue
    }
    const anchor = want && target[want] !== undefined ? want : last
    if (!groups.has(anchor)) groups.set(anchor, [])
    groups.get(anchor).push(key)
    groupOf.set(key, anchor)
  }
  const indent = indentAt(text, obj.members[0].keyStart)
  const firstObj = obj.members.find((m) => m.value.type === 'object' && m.value.members.length)
  const inner = firstObj && indentAt(text, firstObj.value.members[0].keyStart)
  const unit =
    indent !== null && inner && inner.startsWith(indent) && inner.length > indent.length
      ? inner.slice(indent.length)
      : 2
  const sep =
    obj.members.length > 1
      ? text.slice(obj.members[0].value.end, obj.members[1].keyStart)
      : indent !== null
        ? `,\n${indent}`
        : ', '
  const colon = text.slice(obj.members[0].keyEnd, obj.members[0].valueStart)
  const write = (key) => {
    const json = JSON.stringify(entries[key], null, unit)
    return `${JSON.stringify(key)}${colon}${indent === null ? JSON.stringify(entries[key]) : json.replace(/\n/g, `\n${indent}`)}`
  }
  const edits = [...groups].map(([anchor, list]) => ({
    pos: memberOf(obj, anchor).value.end,
    str: list.map((k) => sep + write(k)).join(''),
  }))
  const out = applyTextEdits(text, edits)
  if (
    !sameJson(JSON.parse(out), {
      ...doc,
      ...(field ? { [field]: { ...target, ...entries } } : entries),
    })
  )
    throw new Error('inserting the entries changed more than the entries')
  return out
}

/** Languages Dot may deliver translations in (Traditional Chinese is generated here). */
export const DELIVERED_TRANSLATION_LANGS = ['en', 'fr', 'zh', 'es', 'ja', 'ko']

/**
 * Checks a delivery's translation files (translations/files) against summary.json
 * `translations` and, when given, Dot's ledger: only `<lang>/<id>.json` of a language Dot
 * translates (never zh-TW), each for a template the batch delivers.
 * @param {Record<string, string>} entries repository path → SHA-256 of the extracted bytes
 * @param {{ translations?: Record<string, string> }} summary
 * @param {Set<string>} templates ids of the templates the batch delivers
 * @param {Record<string, string>} [ledger]
 * @param {Set<string>} [later]
 * @returns {string[]} problems
 */
export function verifyTranslations(entries, summary, templates, ledger, later = new Set()) {
  const problems = []
  const re = new RegExp(
    `^packages/templates/translations/(${DELIVERED_TRANSLATION_LANGS.join('|')})/([a-z0-9][a-z0-9._-]*)\\.json$`,
  )
  const listed = summary.translations ?? {}
  for (const [rel, sha] of Object.entries(entries)) {
    const m = rel.match(re)
    if (!m) problems.push(`${rel}: not a translation file a delivery may write`)
    else if (!templates.has(m[2]))
      problems.push(`${rel}: a translation of a template the batch does not deliver`)
    if (!listed[rel]) problems.push(`${rel}: delivered but not in summary.json translations`)
    else if (listed[rel] !== sha) problems.push(`${rel}: SHA-256 differs from summary.json`)
    if (ledger && !later.has(rel) && ledger[rel] !== sha)
      problems.push(`${rel}: ${ledger[rel] ? 'SHA-256 differs from' : 'missing in'} Dot's ledger`)
  }
  for (const rel of Object.keys(listed))
    if (!(rel in entries)) problems.push(`${rel}: in summary.json translations but not delivered`)
  return problems
}

/**
 * What the import does with a translation Dot delivered with a new template (package B):
 * `{ hold }` with the reason when the file is not a translation we ship (no `texts`, as
 * Dot's name-and-tags files; or the template's own language, which a translation never
 * restates); else the translation with its `fonts` completed as `translations.mjs apply`
 * sets them (a hosted family wherever the one named, Dot's or the element's, cannot draw
 * the text; Dot's choice kept where it can) and its `source` hashes: Dot's own when the
 * delivery brings them, else those of the delivered template's text, the source it was
 * translated from (template-semantics.md, Translations, Source hashes); null when nothing
 * changes.
 * @param {any} template
 * @param {any} tr the delivered translation
 * @param {string} lang the translation's language
 * @param {string} templateLang the template's detected language
 * @param {Record<string, any>} families the hosted font families
 */
export function deliveredTranslation(template, tr, lang, templateLang, families) {
  if (typeof tr.texts !== 'object' || tr.texts === null) return { hold: 'no texts' }
  if (lang === templateLang) return { hold: "the template's own language" }
  const fonts = { ...tr.fonts }
  let changed = false
  for (const { key, el } of textElements(template)) {
    const text = tr.texts[key]
    if (typeof text !== 'string') continue
    const family = fonts[key] ?? el.fontFamily
    if (!needsFont(family, text, lang, families)) continue
    fonts[key] = mapFont(family, lang, families)
    changed = true
  }
  if (!changed && tr.source) return null
  // the order apply writes: texts, fonts, then the rest, the source hashes last
  const { texts, fonts: _, source = currentSource(template, tr), ...rest } = tr
  const kept = Object.keys(fonts).length ? { fonts } : {}
  return { translation: { texts, ...kept, ...rest, source } }
}

/**
 * The `source` hashes to record in a delivered template's `i18n` (template-semantics.md,
 * Translations, Source hashes): language → hashes, for each entry that brings none (an
 * entry with Dot's own keeps them). A new template's entries get the delivered English, the
 * source Dot translated from; a relaid one (`ours`: our version before the import) keeps
 * our hash of each item whose value Dot left as it was, and gets the delivered English for
 * the others. Empty when every entry has its hashes.
 * @param {any} template the delivered template
 * @param {any} [ours]
 * @returns {Record<string, Record<string, string>>}
 */
export function deliveredI18nSources(template, ours = null) {
  /** @type {Record<string, Record<string, string>>} */
  const out = {}
  for (const lang of i18nLangs(template)) {
    const entry = template.i18n[lang]
    if (entry.source) continue
    const current = currentI18nSource(template, lang)
    const our = ours?.i18n?.[lang]
    /** @type {Record<string, string>} */
    const source = {}
    for (const key of i18nKeys(entry)) {
      const same = our && JSON.stringify(our[key]) === JSON.stringify(entry[key])
      source[key] = same && typeof our.source?.[key] === 'string' ? our.source[key] : current[key]
    }
    if (Object.keys(source).length) out[lang] = source
  }
  return out
}
