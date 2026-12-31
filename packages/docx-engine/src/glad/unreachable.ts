// SPDX-License-Identifier: Apache-2.0
// What was deleted is gone from the file (docs/spec/docs-source-roundtrip.md).
import type JSZip from 'jszip'
import {
  OVERRIDE_TAG_RE,
  RELATIONSHIP_TAG_RE,
  referencedRelationshipIds,
  relationshipPartPath,
  relationshipTypeName,
  relationshipsOf,
  resolveTargetPath,
  xmlAttr,
} from '../resource-cleanup'
import { decodeEntities } from '../parse-xml-text'

/** the kinds of relationship an XML part names by id; any other counts as used, for real files give
 * the styles or the theme the id of a picture too */
const NAMED_KINDS = new Set([
  'afchunk',
  'chart',
  'chartex',
  'control',
  'customxml',
  'diagramcolors',
  'diagramdata',
  'diagramlayout',
  'diagramquickstyle',
  'footer',
  'hdphoto',
  'header',
  'hyperlink',
  'image',
  'model3d',
  'oleobject',
  'package',
  'printersettings',
])

const STORY_KINDS = new Set(['header', 'footer', 'footnotes', 'endnotes', 'comments'])

/** What hangs on an anchor in a story, by the kind of its part. Notes first: they hold comments. */
const ENTRIES = [
  { kind: 'footnotes', entry: 'w:footnote', anchor: /<w:footnoteReference\b[^>]*>/g },
  { kind: 'endnotes', entry: 'w:endnote', anchor: /<w:endnoteReference\b[^>]*>/g },
  {
    kind: 'comments',
    entry: 'w:comment',
    anchor: /<w:comment(?:Reference|RangeStart|RangeEnd)\b[^>]*>/g,
  },
] as const

const CONTENT_TYPES = '[Content_Types].xml'

/** a package read part by part; `edits` stand before its files */
class Package {
  readonly edits = new Map<string, string>()
  /** the parts the main document hangs its text on, and itself */
  readonly stories = new Map<string, string>()
  /** the first part of each kind of relationship of the main document */
  readonly parts = new Map<string, string>()

  constructor(
    readonly zip: JSZip,
    readonly docPath: string,
  ) {}

  async read(path: string): Promise<string | null> {
    return this.edits.get(path) ?? (await this.zip.file(path)?.async('string')) ?? null
  }

  async rels(source: string) {
    const xml = await this.read(relationshipPartPath(source))
    return relationshipsOf(xml ?? '').map((rel) => ({
      ...rel,
      kind: relationshipTypeName(rel.type),
    }))
  }

  async open(): Promise<this> {
    const stories = [this.docPath]
    for (const rel of await this.rels(this.docPath)) {
      const path = rel.external ? null : resolveTargetPath(this.docPath, rel.target)
      if (!path || !this.zip.file(path)) continue
      if (!this.parts.has(rel.kind)) this.parts.set(rel.kind, path)
      if (STORY_KINDS.has(rel.kind)) stories.push(path)
    }
    for (const path of stories) this.stories.set(path, (await this.read(path)) ?? '')
    return this
  }

  write(path: string, xml: string): void {
    this.edits.set(path, xml)
    if (this.stories.has(path)) this.stories.set(path, xml)
  }

  async unlink(source: string, gone: { id: string; target: string }[]): Promise<void> {
    const path = relationshipPartPath(source)
    const isGone = (tag: string) =>
      gone.some((rel) => rel.id === xmlAttr(tag, 'Id') && rel.target === xmlAttr(tag, 'Target'))
    const xml = (await this.read(path))!
    this.write(
      path,
      xml.replace(RELATIONSHIP_TAG_RE, (tag) => (isGone(tag) ? '' : tag)),
    )
  }

  /** the values of one attribute in the tags of the stories */
  valuesOf(tags: RegExp, name: string): Set<string> {
    const found = new Set<string>()
    for (const xml of this.stories.values())
      for (const [tag] of xml.matchAll(tags)) {
        const value = xmlAttr(tag, name)
        if (value !== undefined) found.add(value)
      }
    return found
  }

  /** every part the relationships lead to from the package root, or from one of `more` */
  async reachable(more: string[] = []): Promise<Set<string>> {
    const reached = new Set<string>()
    const pending = ['', ...more]
    for (let source = pending.pop(); source !== undefined; source = pending.pop())
      for (const rel of await this.rels(source)) {
        const target = rel.external ? null : resolveTargetPath(source, rel.target)
        if (!target || reached.has(target)) continue
        reached.add(target)
        pending.push(target)
      }
    return reached
  }
}

const elements = (name: string) =>
  new RegExp(`<${name}\\b(?:[^>]*/>|[^>]*>[\\s\\S]*?</${name}\\s*>)`, 'g')

const PARA_IDS = /\bw14:paraId\s*=\s*["']([0-9A-Fa-f]+)["']/g
const paraIdsOf = (xml: string) => [...xml.matchAll(PARA_IDS)].map((match) => match[1]!)

/** Notes and comments whose last anchor went, with the replies under them. */
async function dropEntries(was: Package, out: Package): Promise<void> {
  for (const { kind, entry, anchor } of ENTRIES) {
    const path = out.parts.get(kind)
    const xml = path && (await out.read(path))
    if (!xml) continue
    const used = out.valuesOf(anchor, 'w:id')
    const usedBefore = was.valuesOf(anchor, 'w:id')
    const old = (await was.read(was.parts.get(kind) ?? '')) ?? ''
    const before = new Set((old.match(elements(entry)) ?? []).map((note) => xmlAttr(note, 'w:id')))
    const threads = kind === 'comments' ? await threadsOf(out) : new Map<string, string>()
    const goneParas = new Set<string>()
    const drop = (found: string) => {
      const id = xmlAttr(found, 'w:id') ?? ''
      const type = xmlAttr(found.slice(0, found.indexOf('>')), 'w:type')
      if (used.has(id) || (type && type !== 'normal')) return found
      const paras = paraIdsOf(found)
      const parent = paras.map((para) => threads.get(para)).find(Boolean)
      // a reply without an anchor of its own hangs on the comment it answers
      const gone = parent ? goneParas.has(parent) : usedBefore.has(id) || !before.has(id)
      if (!gone) return found
      paras.forEach((para) => goneParas.add(para))
      return ''
    }
    // the second pass takes the replies that stand before their comment
    const pass = (text: string) => text.replace(elements(entry), (found) => drop(found))
    const left = pass(pass(xml))
    if (left !== xml) out.write(path, left)
    if (kind !== 'comments') continue
    // also those the save's own list of comments left out
    const kept = new Set(paraIdsOf(left))
    await dropThreads(out, new Set(paraIdsOf(old + xml).filter((para) => !kept.has(para))))
  }
}

/** the paragraph of each reply, with that of the comment it answers */
async function threadsOf(out: Package): Promise<Map<string, string>> {
  const parents = new Map<string, string>()
  const xml = (await out.read(out.parts.get('commentsextended') ?? '')) ?? ''
  for (const [tag] of xml.matchAll(elements('w15:commentEx'))) {
    const parent = xmlAttr(tag, 'w15:paraIdParent')
    if (parent) parents.set(xmlAttr(tag, 'w15:paraId') ?? '', parent)
  }
  return parents
}

/** The entries of the comments with these paragraphs in the parts that extend comments.xml. */
async function dropThreads(out: Package, gone: Set<string>): Promise<void> {
  // hexadecimal, which each part may write in its own case
  const paras = new Set([...gone].map((id) => id.toUpperCase()))
  const durable = new Set<string>()
  for (const [kind, name, key] of [
    ['commentsextended', 'w15:commentEx', 'w15:paraId'],
    ['commentsids', 'w16cid:commentId', 'w16cid:paraId'],
    ['commentsextensible', 'w16cex:commentExtensible', 'w16cex:durableId'],
    ['documenttasks', 't:Task', ''],
  ] as const) {
    const path = out.parts.get(kind)
    const xml = path && (await out.read(path))
    if (!xml) continue
    const ids = key.endsWith('paraId') ? paras : durable
    const left = xml.replace(elements(name), (found) => {
      // a task hangs on the first comment it names, by the durable id in decimal
      const id = key ? xmlAttr(found, key) : /<t:Comment\b[^>]*?\sid="(\d+)"/.exec(found)?.[1]
      if (!ids.has(id?.toUpperCase() ?? '')) return found
      const durableId = xmlAttr(found, 'w16cid:durableId')
      if (durableId) durable.add(durableId.toUpperCase()).add(`${parseInt(durableId, 16)}`)
      return ''
    })
    if (left === xml) continue
    out.write(path, left)
    if (key || elements(name).test(left)) continue
    const rels = await out.rels(out.docPath)
    await out.unlink(
      out.docPath,
      rels.filter((rel) => rel.kind === kind),
    )
  }
}

/** Relationships that the XML of their part named when it was opened, or that are new, and names no more. */
async function dropRelationships(was: Package, out: Package): Promise<void> {
  for (const relsPath of Object.keys(out.zip.files)) {
    const at = /^(.*\/)?_rels\/([^/]+)\.rels$/.exec(relsPath)
    if (!at) continue
    const source = `${at[1] ?? ''}${at[2]}`
    const rels = await out.rels(source)
    if (!rels.some((rel) => NAMED_KINDS.has(rel.kind))) continue
    const xml = await out.read(source)
    if (!xml) continue
    const used = referencedRelationshipIds(xml)
    const unused = rels.filter((rel) => NAMED_KINDS.has(rel.kind) && !used.has(rel.id))
    if (!unused.length) continue
    const usedBefore = referencedRelationshipIds((await was.read(source)) ?? '')
    const before = new Set((await was.rels(source)).map((rel) => rel.id))
    // customXml: ink, which the text names, but also the data store, which it does not
    const gone = unused.filter(
      (rel) => usedBefore.has(rel.id) || (!before.has(rel.id) && rel.kind !== 'customxml'),
    )
    if (!gone.length) continue
    // no XML names the drawing of a diagram: it goes with the data it was drawn from
    const drawn = gone.map((rel) => rel.target.replace(/data(\d+\.xml)$/, 'drawing$1'))
    for (const rel of rels)
      if (rel.kind === 'diagramdrawing' && drawn.includes(rel.target)) gone.push(rel)
    await out.unlink(source, gone)
  }
}

/** Parts that nothing leads to any more, with their relationships and content types. */
async function dropParts(was: Package, out: Package): Promise<Set<string>> {
  const reachedBefore = await was.reachable()
  // what nothing led to at the start stays, and what it leads to with it
  const orphans = Object.keys(was.zip.files).filter((path) => !reachedBefore.has(path))
  const reached = await out.reachable(orphans)
  const gone = new Set<string>()
  for (const [path, file] of Object.entries(out.zip.files)) {
    if (file.dir || reached.has(path) || path === CONTENT_TYPES) continue
    // relationships go with their part; the data store is the document's, not a paragraph's
    if (/(?:^|\/)_rels\/[^/]*\.rels$|^customXml\//.test(path)) continue
    if (reachedBefore.has(path) || !was.zip.file(path)) gone.add(path)
  }
  for (const path of [...gone]) gone.add(relationshipPartPath(path))
  const types = gone.size && (await out.read(CONTENT_TYPES))
  if (types)
    out.write(
      CONTENT_TYPES,
      types.replace(OVERRIDE_TAG_RE, (tag) => {
        const path = resolveTargetPath('', xmlAttr(tag, 'PartName') ?? '')
        return path && gone.has(path) ? '' : tag
      }),
    )
  return gone
}

const AUTHORED = /<w:[A-Za-z]+\b[^>]*\bw:author\s*=[^>]*>/g

/** the address in what Word writes of an account: S::address::id, i:0#.f|membership|address, or bare */
const addressIn = (text: string) => /[^\s:|"?&<>]+@[^\s:|"?&<>]+/.exec(text)?.[0].toLowerCase()

/** Whether a story or a task still names one of the people: as author, by an @mention or as assignee. */
async function namedIn(pkg: Package): Promise<(person: string) => boolean> {
  const authors = pkg.valuesOf(AUTHORED, 'w:author')
  let words = ''
  let links = ''
  for (const [path, xml] of pkg.stories) {
    // the words without their tags: a run may end inside a name or an address
    const text = xml.replace(/<[^>]*>/g, '')
    words += `${text}\n`
    links += `${text}\n${xml}\n${(await pkg.read(relationshipPartPath(path))) ?? ''}\n`
  }
  const addresses = new Set<string | undefined>()
  for (const [, link] of links.matchAll(/mailto:([^\s"<>]+)/gi))
    addresses.add(addressIn(decodeEntities(link!).replace(/%2B/gi, '+').replace(/%40/g, '@')))
  const mentions = decodeEntities(words).split('@').slice(1)
  const tasks = (await pkg.read(pkg.parts.get('documenttasks') ?? '')) ?? ''
  const accounts = new Set(
    [...tasks.matchAll(/\suserId="([^"]*)"/g)].map(([, id]) => decodeEntities(id!)),
  )
  return (person) => {
    const name = xmlAttr(person, 'w15:author') ?? ''
    if (authors.has(name)) return true
    const account = xmlAttr(person, 'w15:userId') ?? ''
    const address = addressIn(account)
    return (
      (!!address && addresses.has(address)) ||
      accounts.has(account) ||
      // not Ann of @Anna
      (!!name &&
        mentions.some((at) => at.startsWith(name) && !/^[\p{L}\p{N}]/u.test(at.slice(name.length))))
    )
  }
}

/** Names of people whose last comment, tracked change, mention or task went. */
async function dropPeople(was: Package, out: Package): Promise<void> {
  const path = out.parts.get('people')
  const xml = path && (await out.read(path))
  if (!xml) return
  const before = await namedIn(was)
  const now = await namedIn(out)
  const left = xml.replace(elements('w15:person'), (found) =>
    before(found) && !now(found) ? '' : found,
  )
  if (left !== xml) out.write(path, left)
}

/**
 * Takes out of a written package what this save made unreachable: notes and comments without an
 * anchor, relationships their XML no longer names, parts nothing leads to, names of people with
 * nothing left. What was unreachable when the file was opened stays.
 */
export async function dropUnreachable(
  opened: JSZip,
  written: JSZip,
  docPath: string,
): Promise<void> {
  const was = await new Package(opened, docPath).open()
  const out = await new Package(written, docPath).open()
  await dropEntries(was, out)
  await dropRelationships(was, out)
  const gone = await dropParts(was, out)
  for (const path of gone) out.stories.delete(path)
  await dropPeople(was, out)
  for (const [path, xml] of out.edits)
    if (!gone.has(path)) written.file(path, xml, { date: written.file(path)!.date })
  for (const path of gone) written.remove(path)
}
