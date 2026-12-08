// SPDX-License-Identifier: Apache-2.0
// Data-bound content controls (w:sdtPr/w:dataBinding): on open a control shows its bound node's
// value, as Word does; on save an edited control writes its text into the node. Controls are
// never matched with what they were at open (docs/spec/docs-word-fidelity.md, 16).
import type { DocumentPass } from '@gladoffice/docx-engine'
import {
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

// the built-in stores have fixed ids and no itemProps part
const BUILT_IN_STORES: Record<string, string> = {
  '{6C3C8BC8-F283-45AE-878A-BAB7291924A1}': 'docProps/core.xml',
  '{6668398D-A668-4E3E-A5EB-62B293D839F1}': 'docProps/app.xml',
}

// controls whose shown text is not the node's text as it is (Word formats dates; a list shows
// the item's display text)
const NOT_PLAIN =
  /<w:(?:date|richText|picture|docPartObj|group|dropDownList|comboBox)[\s/>]|<w14:checkbox[\s/>]/

// content a text rewrite could damage: fields, objects, nested controls, tracked changes,
// comment ranges, mc branches
const UNSAFE_CONTENT =
  /<(?:w:(?:fldChar|fldSimple|instrText|drawing|pict|object|sdt|ins|del|moveFrom|moveTo|rPrChange|commentRangeStart|commentRangeEnd|footnoteReference|endnoteReference)|mc:AlternateContent)[\s/>]/

const RUN = /<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g
// a run's text, tab and breaks; a paragraph's own tab stops are cut out before this is used
const TEXT = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr|noBreakHyphen|softHyphen)\b[^>]*\/>/g
const CHAR: Record<string, string> = {
  tab: '\t',
  br: '\n',
  cr: '\n',
  noBreakHyphen: String.fromCharCode(0x2011),
  softHyphen: String.fromCharCode(0xad),
}

type Pkg = Parameters<DocumentPass>[1]
interface Store {
  path: string
  xml: string
  tree?: ReturnType<typeof parse> | false
}
interface Control {
  at: number
  from: number
  to: number
  shell: string
  binding: string
  store: Store
  node: El
  value: string
  multi: boolean
}

const safe = (content: string) =>
  !UNSAFE_CONTENT.test(content) && (content.match(/<w:p[\s>]/g) ?? []).length <= 1

// the value as the control shows it: Word runs the lines of a control that is not multi-line together
const shown = (c: Control) => c.value.split(/\r\n?|\n/).join(c.multi ? '\n' : '')

async function loadStores(pkg: Pkg): Promise<Map<string, Store>> {
  const stores = new Map<string, Store>()
  const add = async (id: string, path: string) => {
    const xml = await pkg.read(path)
    if (xml) stores.set(id.toUpperCase(), { path, xml })
  }
  for (const [id, path] of Object.entries(BUILT_IN_STORES)) await add(id, path)
  // an item names its properties part in its relationships; the file name is the fallback
  const itemOf = new Map<string, string>()
  for (const rels of pkg.names.filter((n) => /^customXml\/_rels\/[^/]+\.rels$/i.test(n))) {
    const target = /Target\s*=\s*["'](?:[^"']*\/)?(itemProps[^"'/]*)["']/i.exec(
      (await pkg.read(rels)) ?? '',
    )?.[1]
    if (target) itemOf.set(`customXml/${target}`, rels.replace(/_rels\/|\.rels$/gi, ''))
  }
  for (const name of pkg.names.filter((n) => /^customXml\/itemProps[^/]*\.xml$/i.test(n))) {
    const id = /\bds:itemID\s*=\s*["']([^"']+)["']/.exec((await pkg.read(name)) ?? '')?.[1]
    if (id) await add(id, itemOf.get(name) ?? name.replace(/itemProps/i, 'item'))
  }
  return stores
}

const namespaceOf = (el: El) => el.scope.get(/^<(?:([\w.-]+):)?/.exec(el.open)?.[1] ?? '')

/** The element a plain /prefix:name[n]/… path selects, when it holds text only. A step whose
 * prefix w:prefixMappings names matches the namespace too; Word reads a path with unmapped
 * prefixes by local name (`tdf151912`). */
function boundNode(store: El, xpath: string, mappings: string): El | undefined {
  const ns = new Map(
    [...mappings.matchAll(/xmlns:([\w.-]+)\s*=\s*(["'])(.*?)\2/g)].map((m) => [m[1], m[3]]),
  )
  let nodes: El[] = [store]
  let node: El | undefined
  for (const step of xpath.split('/').filter(Boolean)) {
    const m = /^(?:([\w.-]+):)?([\w.-]+)(?:\[(\d+)\])?$/.exec(step)
    if (!m) return undefined
    const uri = m[1] && ns.get(m[1])
    node = nodes.filter((n) => localName(n) === m[2] && (!uri || namespaceOf(n) === uri))[
      Number(m[3] ?? 1) - 1
    ]
    if (!node) return undefined
    nodes = children(node)
  }
  return node && nodes.length === 0 ? node : undefined
}

// inside a tracked insertion or deletion: the editor splits a control around one
const inRevision = (xml: string, at: number) =>
  ['ins', 'del'].some((r) => xml.lastIndexOf(`<w:${r} `, at) > xml.lastIndexOf(`</w:${r}>`, at))

/** End of the w:sdtContent that opens at `from` (nested controls have their own). */
function contentEnd(xml: string, from: number): number {
  const tag = /<(\/?)w:sdtContent>/g
  tag.lastIndex = from
  let depth = 0
  for (let m = tag.exec(xml); m; m = tag.exec(xml)) {
    depth += m[1] ? -1 : 1
    if (depth === 0) return m.index
  }
  return -1
}

/** The plain-text bound controls of the main part whose node has a value. An empty node is
 * not read: a control's cached text cannot be told from a value typed over its placeholder. */
function controls(xml: string, stores: Map<string, Store>): Control[] {
  const out: Control[] = []
  const sdtPr =
    /<w:sdtPr>((?:(?!<\/w:sdtPr>)[\s\S])*)<\/w:sdtPr>(\s*(?:<w:sdtEndPr\/>|<w:sdtEndPr>[\s\S]*?<\/w:sdtEndPr>)?\s*)<w:sdtContent>/g
  for (let m = sdtPr.exec(xml); m; m = sdtPr.exec(xml)) {
    const binding = /<w:dataBinding\b[^>]*?(?:\/>|>[\s\S]*?<\/w:dataBinding>)/.exec(m[1])?.[0]
    if (!binding || NOT_PLAIN.test(m[1])) continue
    const attr = (name: string) =>
      new RegExp(`\\bw:${name}\\s*=\\s*(["'])(.*?)\\1`).exec(binding)?.[2] ?? ''
    const store = stores.get(attr('storeItemID').toUpperCase())
    // a store is parsed on first use; textOf drops CDATA, so a store holding some is not read
    if (store) store.tree ??= (!store.xml.includes('<![CDATA[') && parse(store.xml)) || false
    const node = store?.tree
      ? boundNode(store.tree.root, attr('xpath'), decode(attr('prefixMappings')))
      : undefined
    const to = contentEnd(xml, sdtPr.lastIndex - '<w:sdtContent>'.length)
    const value = node && textOf(node)
    if (!store || !node || !value || to < 0) continue
    const multi = /<w:text\b[^>]*\bw:multiLine\s*=\s*["'](?:1|true|on)["']/.test(m[1])
    out.push({
      at: m.index,
      from: sdtPr.lastIndex,
      to,
      shell: m[0],
      binding,
      store,
      node,
      value,
      multi,
    })
  }
  return out
}

/** `edits` are [from, to, text], in any order and not overlapping. */
function splice(xml: string, edits: [number, number, string][]): string {
  let out = ''
  let at = 0
  for (const [from, to, text] of edits.sort((a, b) => a[0] - b[0])) {
    out += xml.slice(at, from) + text
    at = to
  }
  return out + xml.slice(at)
}

/** The text of a control's content, as the save writes it to the node. */
const controlText = (content: string) =>
  [...content.replace(/<w:pPr>[\s\S]*?<\/w:pPr>/g, '').matchAll(TEXT)]
    .map((t) => (t[2] ? CHAR[t[2]] : decode(t[1]!)))
    .join('')

/** The first text run takes the value (in its own formatting); the other text runs go. */
function refreshedContent(content: string, c: Control): string | undefined {
  if (!safe(content)) return
  const runs = [...content.matchAll(RUN)].filter((r) => r[0].match(TEXT))
  if (runs.length === 0 || controlText(content) === shown(c)) return
  const text = c.value
    .split(/\r\n?|\n/)
    .map((line) => `<w:t xml:space="preserve">${escapeText(line)}</w:t>`)
    .join(c.multi ? '<w:br/>' : '')
  return splice(
    content,
    runs.map((run, i) => {
      const open = /^<w:r(?:\s[^>]*)?>/.exec(run[0])![0]
      const rPr = /<w:rPr>[\s\S]*?<\/w:rPr>/.exec(run[0])?.[0] ?? ''
      return [run.index, run.index + run[0].length, i === 0 ? `${open}${rPr}${text}</w:r>` : '']
    }),
  )
}

export const refreshDataBindings: DocumentPass = async (xml, pkg) => {
  if (!xml.includes('<w:dataBinding')) return xml
  const edits = controls(xml, await loadStores(pkg)).flatMap((c): [number, number, string][] => {
    const content = refreshedContent(xml.slice(c.from, c.to), c)
    // the value replaces the placeholder text, so the control no longer shows it
    const shell = c.shell.replace(/<w:showingPlcHdr\/>/, '')
    return content === undefined ? [] : [[c.at, c.to, shell + content]]
  })
  return splice(xml, edits)
}

export const writeDataBindings: DocumentPass = async (xml, pkg) => {
  if (!xml.includes('<w:dataBinding')) return xml
  const unbound: Control[] = []
  const edited = new Map<El, { texts: Set<string>; controls: Control[] }>()
  const tracked = new Set<El>()
  for (const c of controls(xml, await loadStores(pkg))) {
    const content = xml.slice(c.from, c.to)
    const text = controlText(content)
    if (text === shown(c)) continue
    if (inRevision(xml, c.at)) {
      tracked.add(c.node)
      unbound.push(c)
    } else if (!safe(content) || (!c.multi && text.includes('\n'))) unbound.push(c)
    else if (text !== '') {
      const edit = edited.get(c.node) ?? { texts: new Set<string>(), controls: [] }
      edit.texts.add(text)
      edit.controls.push(c)
      edited.set(c.node, edit)
    }
  }
  const written = new Set<Store>()
  for (const [node, edit] of edited) {
    // controls of one node edited to different texts, or a part of one in a tracked change:
    // none of them is the value
    if (edit.texts.size > 1 || tracked.has(node)) unbound.push(...edit.controls)
    else {
      node.kids = [escapeText([...edit.texts][0]!)]
      touch(node)
      written.add(edit.controls[0]!.store)
    }
  }
  for (const { path, tree } of written)
    if (tree) pkg.write?.(path, tree.head + serialize(tree.root))
  return splice(
    xml,
    unbound.map((c) => {
      const at = xml.indexOf(c.binding, c.at)
      return [at, at + c.binding.length, '']
    }),
  )
}
