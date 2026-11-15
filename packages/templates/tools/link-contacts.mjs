// SPDX-License-Identifier: MIT
/**
 * Contact details in website and mobile-app templates are links (template-semantics.md,
 * Contact details are links): an email address becomes `mailto:<address>`, a phone number
 * `tel:<digits>` (its leading `+` kept). A text that is essentially the contact (the
 * address or number, with at most a short label) links as an element (`link.url`); a
 * contact inside a longer text links as a run (`href`), only the address or number. Edits
 * keep every other byte of the file, and a second run changes nothing.
 *
 *   node tools/link-contacts.mjs [ids…] [--list <tsv>] [--write] [--report <tsv>]
 *
 * `--list` limits the run to the (template, element) pairs of a TSV whose first two columns
 * are the template id and the element id (an element id names every element of that id in
 * the template). Without `--write` it only reports.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setAt } from './lib/json-text-edit.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))

// Latin letters and digits bound an address or a number; other scripts may touch it
// (a Chinese or Korean word right before or after an address)
const EMAIL =
  /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(?![A-Za-z0-9@-])/g
// digits with spaces, dots, dashes and brackets between them, on one line
const PHONE = /(?<![A-Za-z0-9+\-./])(?:\+\s?)?\(?\d[\d \u00a0().\-\u2011]*\d(?![A-Za-z0-9])/g
/** words that say the number next to them is a phone (lower case) */
const CUES =
  /(?:^|[^\p{L}])(?:call|tel|tel\.|phone|telephone|téléphone|teléfono|telefone|telefon|telefono|text|sms|whatsapp|ring|mobile|mob|cell|appel(?:ez)?|llam[ae]|ligue|anrufen|hotline|helpline)\W*$|(?:电话|電話|전화|致电|手机|☎|📞)\s*[:：]?\s*$/iu
const ID_CUE = /(?:^|[-_])(?:phone|tel|ph\d*|call|whatsapp|mobile)(?:[-_\d]|$)/i
/** the id of a form field's sample value (`field-v-1`, `fld-4-ph`, `form-2-v`, `f1-val`…) */
const FORM_ID =
  /field|fld|input|placeholder|hint|form-(?:\d+-)?(?:v|val|value|p|text)(?:[-_\d]|$)|(?:^|-)f\d*-(?:val|ph|hint|text|v)|(?:^|-)(?:jf|ff|fm|jn|vf)-?v/i
/** the box drawn as a form field around a sample value */
const FIELD_BOX = /box|field|input/i
/** a generic sample address a form shows filled in (not the site's own) */
const SAMPLE_ADDRESS = /^(?:you|your|yourname|name|tu|user|email)@/i
const DATE = /^(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}[./-]\d{1,2}[./-]\d{1,2})$/

/** a number's `tel:` form: digits, with a leading `+` (an international `(0)` dropped) */
export function normalisePhone(raw) {
  let s = raw.trim()
  const plus = s.startsWith('+')
  if (plus) s = s.replace(/\(0\)/, '')
  const digits = s.replace(/\D/g, '')
  if (digits.length < 7 || digits.length > 15) return null
  return (plus ? '+' : '') + digits
}

/**
 * The contacts of a text, in order: `{ kind, start, end, href }`, or with `skip` (a reason)
 * for a number that looks like a phone but cannot be linked as one. `idCue` says the
 * element is a phone field by its id (a whole-line number then counts without a cue).
 */
export function findContacts(text, { idCue = false } = {}) {
  const out = []
  const taken = []
  for (const m of text.matchAll(EMAIL)) {
    const start = m.index
    const end = start + m[0].length
    out.push({ kind: 'email', start, end, text: m[0], href: `mailto:${m[0]}` })
    taken.push([start, end])
  }
  for (const m of text.matchAll(PHONE)) {
    let raw = m[0]
    let start = m.index
    // a closing bracket the match ends on without opening it is not the number's
    while (raw.endsWith(')') && (raw.match(/\(/g) ?? []).length < (raw.match(/\)/g) ?? []).length)
      raw = raw.slice(0, -1)
    // an opening bracket that never closes (a phrase in brackets) is not the number's
    if (raw.startsWith('(') && !raw.includes(')')) {
      raw = raw.slice(1)
      start += 1
    }
    raw = raw.replace(/[\s.\-]+$/, '')
    const end = start + raw.length
    if (taken.some(([a, b]) => start < b && end > a)) continue
    const digits = raw.replace(/\D/g, '')
    if (digits.length < 7) continue
    const lineStart = text.lastIndexOf('\n', start - 1) + 1
    const lineEnd = text.indexOf('\n', end) < 0 ? text.length : text.indexOf('\n', end)
    const before = text.slice(lineStart, start)
    const after = text.slice(end, lineEnd)
    const wholeLine = !before.trim() && !after.replace(/^\s*\((?:whatsapp|sms)\)/i, '').trim()
    const plus = raw.startsWith('+')
    const cue = CUES.test(before)
    if (DATE.test(raw.trim()) || /^\d{4}\s*[-–]\s*\d{4}$/.test(raw.trim())) continue
    // a number that ends its line after a separator (`Maya Brown / 876 555 0148`)
    const afterSeparator = !after.trim() && /\S\s*[·/|]\s*$/.test(before)
    const spaced = /[\s().-]/.test(raw)
    if (!plus && !cue && !((wholeLine && (idCue || spaced)) || (afterSeparator && spaced))) continue
    const contact = { kind: 'phone', start, end, text: raw }
    // a range, an extension or a second number glued on: no single number to dial
    if (/^\s*(?:[–—/]|-\s*\d|(?:ext|x)\.?\s*\d)/i.test(after)) contact.skip = 'extension or range'
    else if (digits.length > 15) contact.skip = 'more than 15 digits'
    else contact.href = `tel:${normalisePhone(raw)}`
    out.push(contact)
  }
  return out.sort((a, b) => a.start - b.start)
}

const LABEL_MAX = 16

/** whether a text is essentially one contact: the contact with at most a short label */
export function isEssentiallyContact(text, contact) {
  const rest = (text.slice(0, contact.start) + ' ' + text.slice(contact.end))
    .replace(/[\s:：·•|,;()\-–—/]+/g, ' ')
    .trim()
  if (!rest) return true
  return rest.length <= LABEL_MAX && rest.split(' ').length <= 2 && !text.includes('\n')
}

/** the paragraphs of a text element, as runs (its own, or one plain run per line) */
function paragraphsOf(el) {
  if (Array.isArray(el.paragraphs)) return JSON.parse(JSON.stringify(el.paragraphs))
  return el.text.split('\n').map((line) => ({ runs: [{ text: line }] }))
}

/** the paragraphs with each contact's span cut into its own run carrying `href` */
export function linkRuns(el, contacts) {
  const paragraphs = paragraphsOf(el)
  let offset = 0
  for (const p of paragraphs) {
    const runs = []
    for (const run of p.runs) {
      const a = offset
      const b = offset + run.text.length
      const cuts = new Set([a, b])
      for (const c of contacts) {
        if (c.start > a && c.start < b) cuts.add(c.start)
        if (c.end > a && c.end < b) cuts.add(c.end)
      }
      const points = [...cuts].sort((x, y) => x - y)
      for (let i = 0; i + 1 < points.length; i++) {
        const [s, e] = [points[i], points[i + 1]]
        const piece = { ...run, text: run.text.slice(s - a, e - a) }
        const c = contacts.find((k) => s >= k.start && e <= k.end)
        if (c) piece.href = c.href
        runs.push(piece)
      }
      offset = b
    }
    p.runs = runs
    offset += 1 // the line break between paragraphs
  }
  return paragraphs
}

/**
 * What to do with one text element: `{ action: 'element', link }`, `{ action: 'runs',
 * paragraphs }`, `{ action: 'linked' }` (it links already) or `{ action: 'skip', reason }`, with the contacts found (`skipped` lists
 * numbers left alone inside a text that is otherwise linked). `linkedAbove` says a group
 * around the element already links.
 */
export function planElement(el, { linkedAbove = false, ancestorIds = [], siblings = [] } = {}) {
  const contacts = findContacts(el.text, {
    idCue: [el.id, ...ancestorIds].some((id) => ID_CUE.test(id ?? '')),
  })
  const plan = (action, extra) => ({ action, contacts, ...extra })
  if (!contacts.length) return plan('none')
  if (el.link) return plan('linked', { reason: 'the element links' })
  if ((el.paragraphs ?? []).some((p) => p.runs.some((r) => r.href)))
    return plan('linked', { reason: 'its runs link' })
  if (linkedAbove) return plan('skip', { reason: 'a group around it already links' })
  const linkable = contacts.filter((c) => c.href)
  // a form shown filled in: its sample value is not the site's contact
  const lone = contacts.length === 1 && isEssentiallyContact(el.text, contacts[0])
  const sampleField =
    [el.id, ...ancestorIds.slice(-2)].some((id) => FORM_ID.test(id ?? '')) ||
    siblings.some((s) => s.type === 'shape' && FIELD_BOX.test(s.id ?? '')) ||
    SAMPLE_ADDRESS.test(contacts[0].text)
  if (lone && sampleField) return plan('skip', { reason: 'a form field’s sample value' })
  const skipped = contacts.filter((c) => !c.href)
  if (!linkable.length) return plan('skip', { reason: skipped[0].skip })
  if (contacts.length === 1 && isEssentiallyContact(el.text, linkable[0]))
    return plan('element', { link: { url: linkable[0].href }, skipped })
  return plan('runs', { paragraphs: linkRuns(el, linkable), skipped })
}

/** each text element of a template with its JSON path and the ids of the groups around it */
export function* textElements(template) {
  for (let p = 0; p < template.pages.length; p++) {
    const visit = function* (els, path, linkedAbove, ancestorIds) {
      for (let i = 0; i < els.length; i++) {
        const el = els[i]
        const at = [...path, i]
        if (el.type === 'text' && typeof el.text === 'string')
          yield { el, path: at, page: template.pages[p], linkedAbove, ancestorIds, siblings: els }
        if (Array.isArray(el.children))
          yield* visit(el.children, [...at, 'children'], linkedAbove || !!el.link, [
            ...ancestorIds,
            el.id,
          ])
      }
    }
    yield* visit(template.pages[p].elements, ['pages', p, 'elements'], false, [])
  }
}

/**
 * Links the contacts of one template's JSON text. `only` (a Set of element ids) limits it
 * to those elements. Returns the new text and one row per element with contacts.
 */
export function linkTemplate(json, { only } = /** @type {{ only?: Set<string> }} */ ({})) {
  const template = JSON.parse(json)
  const rows = []
  let text = json
  if (!['website', 'mobile-app'].includes(template.category)) return { text, rows }
  for (const { el, path, page, linkedAbove, ancestorIds, siblings } of textElements(template)) {
    if (only && !only.has(el.id)) continue
    const plan = planElement(el, { linkedAbove, ancestorIds, siblings })
    if (plan.action === 'none') continue
    if (plan.action === 'element') text = setAt(text, [...path, 'link'], plan.link)
    if (plan.action === 'runs') text = setAt(text, [...path, 'paragraphs'], plan.paragraphs)
    rows.push({ template: template.id, page: page.id, element: el.id, ...plan })
  }
  // a listed element with nothing to link anywhere in the template
  for (const id of only ?? [])
    if (!rows.some((r) => r.element === id))
      rows.push({
        template: template.id,
        element: id,
        action: 'skip',
        contacts: [],
        reason: 'no address or number the rules link',
      })
  return { text, rows }
}

function readList(file) {
  const byTemplate = new Map()
  for (const line of readFileSync(file, 'utf8').trim().split('\n').slice(1)) {
    const [template, element] = line.split('\t')
    if (!byTemplate.has(template)) byTemplate.set(template, new Set())
    byTemplate.get(template).add(element)
  }
  return byTemplate
}

function main(argv) {
  const flag = (name) => {
    const i = argv.indexOf(name)
    return i < 0 ? undefined : argv.splice(i, 2)[1]
  }
  const list = flag('--list')
  const report = flag('--report')
  const write = argv.includes('--write')
  const ids = argv.filter((a) => !a.startsWith('--'))
  const dir = join(root, 'templates')
  const scope = list ? readList(list) : null
  const files = ids.length
    ? ids.map((id) => `${id}.json`)
    : scope
      ? [...scope.keys()].map((id) => `${id}.json`)
      : readdirSync(dir).filter((f) => f.endsWith('.json'))
  const out = []
  let changed = 0
  for (const file of files) {
    const json = readFileSync(join(dir, file), 'utf8')
    const id = file.replace(/\.json$/, '')
    const { text, rows } = linkTemplate(json, { only: scope?.get(id) })
    out.push(...rows)
    if (text !== json) {
      changed++
      if (write) writeFileSync(join(dir, file), text)
    }
  }
  const count = (action) => out.filter((r) => r.action === action).length
  console.log(
    `${files.length} templates, ${changed} ${write ? 'changed' : 'to change'}: ` +
      `${count('element')} element links, ${count('runs')} run-linked texts, ` +
      `${count('linked')} already linked, ${count('skip')} skipped`,
  )
  if (report) {
    const lines = ['template\tpage\telement\taction\treason\tcontacts']
    for (const r of out) {
      const contacts = r.contacts
        .map((c) => `${c.kind}:${c.text}${c.href ? ` → ${c.href}` : ` (skipped: ${c.skip})`}`)
        .join(' | ')
      lines.push(
        [r.template, r.page ?? '', r.element, r.action, r.reason ?? '', contacts].join('\t'),
      )
    }
    writeFileSync(report, lines.join('\n') + '\n')
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
