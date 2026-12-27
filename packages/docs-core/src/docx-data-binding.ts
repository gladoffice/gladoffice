// SPDX-License-Identifier: Apache-2.0
// Data-bound content controls (w:sdtPr/w:dataBinding): on open a control shows its bound node's
// value, as Word does; on save a control whose text changed since the open writes it into the
// node, or drops its binding (docs/spec/docs-word-fidelity.md, 16).
import { resolveTarget } from '@gladoffice/ooxml-repair/opc'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { formatFieldDate, readFieldDate } from './editor/date-field'
import { sdtCheckboxIsChecked, type DocumentPass } from '@gladoffice/docx-engine'
import {
  attr as xmlAttr,
  setAttr,
  children,
  decode,
  escapeText,
  localName,
  parse,
  serialize,
  textOf,
  touch,
  type El,
} from '@gladoffice/ooxml-repair/xml'
import { NAMES } from './control-names'

// the built-in stores have fixed ids and no itemProps part
const BUILT_IN_STORES: Record<string, string> = {
  '{6C3C8BC8-F283-45AE-878A-BAB7291924A1}': 'docProps/core.xml',
  '{6668398D-A668-4E3E-A5EB-62B293D839F1}': 'docProps/app.xml',
}

// A list shows the display text, which need not be the stored value.
const UNSUPPORTED = /<w:(?:richText|picture|docPartObj|group|dropDownList|comboBox)[\s/>]/

// content a text rewrite could damage: fields, objects, nested controls, tracked changes,
// comment ranges, mc branches, page and column breaks
const UNSAFE_CONTENT =
  /<(?:w:(?:fldChar|fldSimple|instrText|drawing|pict|object|sdt|moveFrom|moveTo|rPrChange|commentRangeStart|commentRangeEnd|footnoteReference|endnoteReference)|mc:AlternateContent)[\s/>]|<w:br\b[^>]*\bw:type\s*=\s*["'](?:page|column)/

const RUN = /<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g
// a run's text, tab and breaks; a paragraph's own tab stops are cut out before this is used
const TEXT = /<w:t(\s[^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr|noBreakHyphen|softHyphen)\b[^>]*\/>/g
const CHAR: Record<string, string> = {
  tab: '\t',
  br: '\n',
  cr: '\n',
  noBreakHyphen: String.fromCharCode(0x2011),
  softHyphen: String.fromCharCode(0xad),
}
const SDT =
  /<w:sdtPr\s*>((?:(?!<\/w:sdtPr\s*>)[\s\S])*)<\/w:sdtPr\s*>(\s*(?:<w:sdtEndPr\s*\/>|<w:sdtEndPr\s*>[\s\S]*?<\/w:sdtEndPr\s*>)?\s*)<w:sdtContent\s*>/g
const REVISION = /<(\/?)w:(?:ins|del|moveFrom|moveTo)\b[^>]*?(\/?)>/g

type Pkg = Parameters<DocumentPass>[1]
interface Store {
  path: string
  xml: string
  tree?: ReturnType<typeof parse> | false
}
// `key` is the same control at open and on save
interface Control {
  key: string
  at: number
  from: number
  to: number
  shell: string
  binding: string
  text: string
  writable: boolean
  attribute?: string
  value: string
  multi: boolean
  revised: boolean
  store?: Store
  node?: El
}

async function loadStores(pkg: Pkg): Promise<Map<string, Store | null>> {
  const stores = new Map<string, Store | null>()
  const add = async (id: string, path: string) => {
    const xml = await pkg.read(path)
    // two parts with one id: neither is read
    if (xml) stores.set(id.toUpperCase(), stores.has(id.toUpperCase()) ? null : { path, xml })
  }
  for (const [id, path] of Object.entries(BUILT_IN_STORES)) await add(id, path)
  // an item names its properties part in its relationships
  for (const rels of pkg.names.filter((n) => /^customXml\/_rels\/[^/]+\.rels$/i.test(n))) {
    const rel = /<Relationship\b[^>]*\/customXmlProps["'][^>]*>/.exec(
      (await pkg.read(rels)) ?? '',
    )?.[0]
    const target = rel && /\bTarget\s*=\s*["']([^"']+)["']/.exec(rel)?.[1]
    const props = target && (await pkg.read(resolveTarget(rels, target)))
    const id = props && /\b(?:[\w.-]+:)?itemID\s*=\s*["']([^"']+)["']/.exec(props)?.[1]
    if (id) await add(id, rels.replace(/_rels\/|\.rels$/gi, ''))
  }
  return stores
}

const namespaceOf = (el: El) => el.scope.get(/^<(?:([\w.-]+):)?/.exec(el.open)?.[1] ?? '')
// a parent's children by name, once: one control per row of a long list stays linear
const picked = new WeakMap<El, Map<string, El[]>>()

// A plain path names a leaf or an attribute. Word matches an unmapped
// prefix by local name (`tdf151912`); a step without a prefix skips a prefixed element.
function boundNode(store: El, xpath: string, mappings: string, attribute?: string): El | undefined {
  const ns = new Map(
    [...mappings.matchAll(/xmlns:([\w.-]+)\s*=\s*(["'])(.*?)\2/g)].map((m) => [m[1], m[3]]),
  )
  const [root, ...steps] = xpath.split('/')
  if (root !== '' || steps.length === 0) return undefined
  let node: El | undefined = { kids: [store] } as El
  for (const step of steps) {
    const m = /^(?:([\w.-]+):)?([\w.-]+)(?:\[(\d+)\])?$/.exec(step)
    const parent: El | undefined = node
    if (!m || !parent) return undefined
    const uri = m[1] && ns.get(m[1])
    const byName: Map<string, El[]> = picked.get(parent) ?? new Map()
    picked.set(parent, byName)
    const name = `${m[1] ? uri || '*' : ''} ${m[2]}`
    const list: El[] =
      byName.get(name) ??
      children(parent).filter(
        (n) =>
          localName(n) === m[2] &&
          (uri ? namespaceOf(n) === uri : m[1] || !/^<[\w.-]+:/.test(n.open)),
      )
    byName.set(name, list)
    node = list[Number(m[3] ?? 1) - 1]
  }
  if (attribute) return node && xmlAttr(node, attribute) !== undefined ? node : undefined
  return node && children(node).length === 0 ? node : undefined
}

// nested controls have their own w:sdtContent
function contentEnd(xml: string, from: number): number {
  const tag = /<(\/?)w:sdtContent\s*>/g
  tag.lastIndex = from
  let depth = 1
  for (let m = tag.exec(xml); m; m = tag.exec(xml)) {
    depth += m[1] ? -1 : 1
    if (depth === 0) return m.index
  }
  return -1
}

// as the editor reads it: a w:t without xml:space keeps no spaces at its ends
const controlText = (content: string) =>
  [...content.replace(/<w:pPr>[\s\S]*?<\/w:pPr>/g, '').matchAll(TEXT)]
    .map((t) =>
      t[3]
        ? CHAR[t[3]]
        : /\bxml:space\s*=\s*["']preserve["']/.test(t[1] ?? '')
          ? decode(t[2]!)
          : decode(t[2]!).trim(),
    )
    .join('')

const attr = (source: string, name: string) =>
  new RegExp(`\\bw:${name}\\s*=\\s*(["'])(.*?)\\1`).exec(source)?.[2] ?? ''

function controls(xml: string, stores: Map<string, Store | null>): Control[] {
  const out: Control[] = []
  const seen = new Map<string, number>()
  const sdt = new RegExp(SDT)
  const revisions = [...xml.matchAll(REVISION)]
  let depth = 0
  let next = 0
  for (let m = sdt.exec(xml); m; m = sdt.exec(xml)) {
    // rich text is bound by w15's own element; a repeating section's is about its items, not its text
    const bound = m[1]!.includes('<w15:repeatingSection') ? '<w:dataBinding' : ':dataBinding'
    const binding = m[1]!.match(NAMES)?.find((name) => name.includes(bound)) ?? ''
    const from = m.index + m[0].length
    const to = contentEnd(xml, from)
    if (to < 0) continue
    // the tracked insertions and deletions the control sits in
    for (; next < revisions.length && revisions[next]!.index < m.index; next++)
      if (!revisions[next]![2]) depth += revisions[next]![1] ? -1 : 1
    const store = stores.get(attr(binding, 'storeItemID').toUpperCase()) ?? undefined
    // a store is parsed on first use; textOf drops CDATA, so a store holding some is not read
    if (store) store.tree ??= (!store.xml.includes('<![CDATA[') && parse(store.xml)) || false
    const xpath = attr(binding, 'xpath')
    const attribute = /\/@([\w.-]+)$/.exec(xpath)?.[1]
    const node = store?.tree
      ? boundNode(
          store.tree.root,
          attribute ? xpath.slice(0, -attribute.length - 2) : xpath,
          decode(attr(binding, 'prefixMappings')),
          attribute,
        )
      : undefined
    const id = /<w:id\b[^>]*>/.exec(m[1])?.[0]
    const tag = /<w:tag\b[^>]*>/.exec(m[1])?.[0] ?? ''
    const name = id
      ? `id ${attr(id, 'val')}`
      : ['tag', attr(tag, 'val'), attr(binding, 'xpath'), attr(binding, 'storeItemID')].join(' ')
    const n = seen.get(name) ?? 0
    seen.set(name, n + 1)
    const content = xml.slice(from, to)
    const text = controlText(content)
    out.push({
      attribute,
      value: text,
      key: `${name} ${n}`,
      at: m.index,
      from,
      to,
      shell: m[0],
      binding,
      text,
      writable:
        !UNSUPPORTED.test(m[1]) &&
        !UNSAFE_CONTENT.test(content) &&
        (content.match(/<w:p[\s>]/g) ?? []).length <= 1,
      multi: /<w:text\b[^>]*\bw:multiLine\s*=\s*["'](?:1|true|on)["']/.test(m[1]),
      revised: depth > 0,
      store,
      node,
    })
  }
  return out
}

// edits do not overlap
function splice(xml: string, edits: [number, number, string][]): string {
  let out = ''
  let at = 0
  for (const [from, to, text] of edits.sort((a, b) => a[0] - b[0])) {
    out += xml.slice(at, from) + text
    at = to
  }
  return out + xml.slice(at)
}

// the first whole w:rPr: a tracked format change (w:rPrChange) holds a w:rPr of its own
function runProps(xml: string): string {
  const tag = /<(\/?)w:rPr\b[^>]*?(\/?)>/g
  let depth = 0
  let start = 0
  for (let m = tag.exec(xml); m; m = tag.exec(xml)) {
    if (m[2]) {
      if (!depth) return m[0]
    } else if (!m[1]) {
      if (!depth++) start = m.index
    } else if (!--depth) return xml.slice(start, m.index + m[0].length)
  }
  return ''
}

// Word runs the lines of a control that is not multi-line together
const shown = (value: string, multi: boolean) => value.split(/\r\n?|\n/).join(multi ? '\n' : '')

// The first text run takes the value in its own formatting; the other text runs go. Content
// with no text run gets one, at the end of its paragraph, in the control's sdtPr/rPr (rPr).
function refreshedContent(
  content: string,
  value: string,
  multi: boolean,
  rPr: string,
): string | undefined {
  if (controlText(content) === shown(value, multi)) return
  const runs = [...content.matchAll(RUN)].filter((r) => r[0].match(TEXT))
  const text = value
    .split(/\r\n?|\n/)
    .map((line) => `<w:t xml:space="preserve">${escapeText(line)}</w:t>`)
    .join(multi ? '<w:br/>' : '')
  if (runs.length === 0) {
    const end = /<w:p(\s[^>]*)?\/>|<\/w:p>/.exec(content)
    const added = `<w:r>${rPr}${text}</w:r>`
    if (!end) return /<w:p[\s>]/.test(content) ? undefined : content + added
    const at = end[0] === '</w:p>' ? `${added}</w:p>` : `<w:p${end[1] ?? ''}>${added}</w:p>`
    return content.slice(0, end.index) + at + content.slice(end.index + end[0].length)
  }
  return splice(
    content,
    runs.map((run, i) => {
      const open = /^<w:r(?:\s[^>]*)?>/.exec(run[0])![0]
      const rPr = runProps(run[0])
      return [run.index, run.index + run[0].length, i === 0 ? `${open}${rPr}${text}</w:r>` : '']
    }),
  )
}

// An empty node is not read: the control shows its placeholder, and text typed over it is
// written on save.
export const refreshDataBindings: DocumentPass = async (xml, pkg) => {
  if (!xml.includes('<w:dataBinding')) return xml
  const edits = controls(xml, await loadStores(pkg)).flatMap((c): [number, number, string][] => {
    if (
      !c.writable ||
      /<w:date\b|<w14:checkbox\b/.test(c.shell) ||
      /<w:(ins|del)\b/.test(xml.slice(c.from, c.to))
    )
      return []
    const value = boundValue(c)
    // sdtEndPr, after sdtPr in the shell, formats the control's end mark, not its content
    const rPr = runProps(c.shell.slice(0, c.shell.indexOf('</w:sdtPr')))
    const content = value
      ? refreshedContent(xml.slice(c.from, c.to), value, c.multi, rPr)
      : undefined
    // the value replaces the placeholder text, so the control no longer shows it
    const shell = c.shell.replace(/<w:showingPlcHdr\s*\/>/, '')
    return content === undefined ? [] : [[c.at, c.to, shell + content]]
  })
  return splice(xml, edits)
}

/**
 * Each id and binding only on the first part of a control that Enter or a tracked change split, or
 * as often as the opened file has it. A part whose text was cut or deleted comes last.
 */
function withoutCopies(xml: string, base: string): string {
  const [opened, kept] = [new Map<string, Control[]>(), new Map<string, Control[]>()]
  const names = (c: Control) => (c.shell.match(NAMES) ?? []).sort() // an id sorts last
  const add = (to: typeof kept, c: Control) =>
    names(c).forEach((name) => to.set(name, [...(to.get(name) ?? []), c]))
  for (const c of controls(base, new Map())) add(opened, c)
  const copies = controls(xml, new Map()).sort((a, b) => +!a.text - +!b.text)
  const edits = copies.flatMap((c): [number, number, string][] => {
    const name = names(c).at(-1) ?? ''
    const [was, now] = [opened.get(name) ?? [], kept.get(name) ?? []]
    const first = now.length >= was.length ? now[0] : undefined
    // the parts of a control split in its line by a tracked change are for the save to judge
    const part = (o: Control) =>
      !name.startsWith('<w:id') &&
      !xml.slice(Math.min(o.at, c.at), Math.max(o.at, c.at)).includes('</w:p>')
    if (first && !part(first)) return [[c.at, c.from, c.shell.replace(NAMES, '')]]
    add(kept, c)
    return []
  })
  return splice(xml, edits)
}

function boundValue(c: Control) {
  return c.node && (c.attribute ? decode(xmlAttr(c.node, c.attribute)!) : textOf(c.node))
}

function dateValue(c: Control) {
  const val = (tag: string) =>
    decode(attr(new RegExp('<w:' + tag + '\\b[^>]*>').exec(c.shell)?.[0] ?? '', 'val'))
  const date = readFieldDate(c.text, val('dateFormat'), val('lid'))
  const iso = date && formatFieldDate(date, 'yyyy-MM-dd')
  const full = iso && iso + 'T00:00:00Z'
  c.shell = c.shell.replace(/<w:date\b[^>]*>/, (tag) =>
    tag
      .replace(/\s+w:fullDate\s*=\s*(["']).*?\1/, '')
      .replace('<w:date', full ? '<w:date w:fullDate="' + full + '"' : '<w:date'),
  )
  const mode = val('storeMappedDataAs')
  return (mode === 'dateTime' ? full : mode === 'date' ? iso : undefined) ?? c.text
}

export const writeDataBindings: DocumentPass = async (source, pkg) => {
  if (!source.includes('<w:sdtPr') || !pkg.base) return source
  const xml = withoutCopies(source, pkg.base)
  if (!/<w(?:15)?:(dataBinding|date|showingPlcHdr)\b/.test(pkg.base)) return xml
  const edits: [number, number, string][] = []
  const stores = xml.includes('<w:dataBinding')
    ? await loadStores(pkg)
    : new Map<string, Store | null>()
  const opened = new Map(controls(pkg.base, stores).map((c) => [c.key, c]))
  const byNode = new Map<string, Control[]>()
  const changed: Control[] = []
  for (const c of controls(xml, stores)) {
    const before = opened.get(c.key)
    if (before?.text === c.text) continue
    if (before?.shell.includes('<w:showingPlcHdr')) {
      c.shell = c.shell.replace(/<w:showingPlcHdr\b[^>]*\/>/g, '')
      for (const m of xml
        .slice(c.from, c.to)
        .matchAll(/<w:rStyle\b[^>]*\bw:val=["']PlaceholderText["'][^>]*\/>/g)) {
        const at = c.from + m.index
        edits.push([at, at + m[0].length, ''])
      }
    }
    if (c.shell.includes('<w:date') && before) c.value = dateValue(c)
    if (c.shell.includes('<w14:checkbox') && before) {
      // Rebuilding a run may replace cached text with the glyph without toggling the box.
      const checked = sdtCheckboxIsChecked(c.shell, c.text)
      if (checked === sdtCheckboxIsChecked(before.shell, before.text)) continue
      c.value = String(checked)
    }
    changed.push(c)
    if (!c.binding) continue
    // Deleting a twin without an id can give its key to a control already showing its value.
    if (c.node && c.value === shown(boundValue(c)!, c.multi)) continue
    const group = c.node ? c.store!.path + ' ' + c.node.s + ' ' + (c.attribute ?? '') : c.key
    byNode.set(group, [...(byNode.get(group) ?? []), c])
  }
  const unbound: Control[] = []
  const written = new Map<Store, Control[]>()
  for (const edited of byNode.values()) {
    const { node, attribute, value: text } = edited[0]!
    // a part of a control in a tracked change, a control new since the open (the editor splits
    // a control around a tracked change), or two edits of one node that disagree: none of them
    // is the value
    const writable = edited.every(
      (c) =>
        opened.get(c.key)?.writable &&
        c.writable &&
        !c.revised &&
        c.value === text &&
        (c.multi || !text.includes('\n')),
    )
    if (!writable || !node) unbound.push(...edited)
    else {
      if (attribute) setAttr(node, attribute, escapeMarkup(text))
      else {
        node.kids = [escapeText(text)]
        touch(node)
      }
      const store = edited[0]!.store!
      written.set(store, [...(written.get(store) ?? []), ...edited])
    }
  }
  for (const [store, edited] of written) {
    const { root } = store.tree as { root: El }
    const out = store.xml.slice(0, root.s) + serialize(root) + store.xml.slice(root.e)
    if (!pkg.write?.(store.path, out)) unbound.push(...edited)
  }
  for (const c of unbound) c.shell = c.shell.replace(c.binding, '')
  for (const c of changed)
    if (c.shell !== xml.slice(c.at, c.from)) edits.push([c.at, c.from, c.shell])
  return splice(xml, edits)
}
