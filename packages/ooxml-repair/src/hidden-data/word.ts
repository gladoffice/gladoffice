// SPDX-License-Identifier: Apache-2.0
// Word's categories (docs/spec/office-hidden-data.md): comments, tracked changes (accepted),
// hidden text and the personal information Word's removePersonalInformation covers.
import { attr, children, make, setAttr, touch, walk, type El } from '../xml'
import { found, named, type Handler } from './common'
import { removeEl, textOf, unwrap, type Pkg } from './pkg'

/**
 * The parts with document content: the main part and its headers, footers and notes; `all`: the
 * comments too, and the style and list definitions, which hold tracked changes of their own.
 */
function contentParts(pkg: Pkg, all = false): string[] {
  const types = ['header', 'footer', 'footnotes', 'endnotes', 'glossaryDocument']
  if (all) types.push('comments', 'styles', 'numbering')
  return [pkg.main, ...types.flatMap((t) => pkg.targets(pkg.main, t))].filter((p) => pkg.has(p))
}
const roots = (pkg: Pkg, all = false) =>
  contentParts(pkg, all)
    .map((p) => pkg.xml(p))
    .filter((r): r is El => !!r)

const on = (el: El | undefined) => !!el && !/^(0|false|off)$/.test(attr(el, 'w:val') ?? '')
const child = (el: El | null | undefined, name: string) =>
  el ? children(el).find((k) => k.name === name) : undefined
const nextElement = (el: El): El | undefined => {
  const kids = el.parent?.kids ?? []
  for (let i = kids.indexOf(el) + 1; i < kids.length; i++) {
    const k = kids[i]!
    if (typeof k !== 'string') return k
  }
  return undefined
}

/**
 * The paragraph's content moves to the start of the next paragraph, whose mark (and so
 * properties) it takes, as Word joins a paragraph whose mark went. A paragraph before a
 * table or ending a section stays.
 */
function join(p: El): void {
  const next = nextElement(p)
  const pPr = child(p, 'w:pPr')
  if (!next || next.name !== 'w:p' || child(pPr, 'w:sectPr')) return
  const moved = p.kids.filter((k): k is El => typeof k !== 'string' && k.name !== 'w:pPr')
  const at = next.kids.findIndex((k) => typeof k !== 'string' && k.name === 'w:pPr') + 1
  for (const k of moved) k.parent = next
  next.kids.splice(at, 0, ...moved)
  touch(next)
  removeEl(p)
}

const COMMENT_TYPES = [
  'comments',
  'commentsExtended',
  'commentsIds',
  'commentsExtensible',
  'people',
]

const comments = (pkg: Pkg) =>
  pkg
    .targets(pkg.main, 'comments')
    .flatMap((part) => named(pkg.xml(part), 'comment'))
    .filter((el) => el.name === 'w:comment')

export const wordComments: Handler = {
  inspect: (pkg) =>
    found(comments(pkg).map((c) => `${attr(c, 'w:author') ?? ''}: ${textOf(c).trim()}`)),
  remove(pkg) {
    for (const type of COMMENT_TYPES)
      for (const part of pkg.targets(pkg.main, type)) pkg.remove(part)
    for (const root of roots(pkg))
      for (const el of walk(root)) {
        if (el.name === 'w:commentRangeStart' || el.name === 'w:commentRangeEnd') removeEl(el)
        else if (el.name === 'w:commentReference') {
          const run = el.parent
          const others = run ? children(run).filter((k) => k !== el && k.name !== 'w:rPr') : []
          removeEl(run?.name === 'w:r' && !others.length ? run : el)
        }
      }
  },
}

const PROPERTY_MARKS = new Set(['w:rPr', 'w:trPr', 'w:numPr', 'w:pPr'])
const MARKS = /^w:(\w+Pr(Ex)?Change|tblGridChange|numberingChange|cellIns|cellMerge)$/
const RANGES =
  /^w:(moveFrom|moveTo|customXmlIns|customXmlDel|customXmlMoveFrom|customXmlMoveTo)Range(Start|End)$/
const isRevision = (el: El) =>
  /^w:(ins|del|moveFrom|moveTo|cellDel)$/.test(el.name) || MARKS.test(el.name)

const revisions = (pkg: Pkg) => roots(pkg, true).flatMap((r) => walk(r).filter(isRevision))

/** Accept every tracked change under `root`. */
function accept(root: El): void {
  const joins: El[] = []
  const gone: El[] = []
  for (const el of walk(root)) {
    const parent = el.parent
    if (el.name === 'w:ins' || el.name === 'w:moveTo') {
      if (parent && PROPERTY_MARKS.has(parent.name)) removeEl(el)
      else unwrap(el)
    } else if (el.name === 'w:del' || el.name === 'w:moveFrom') {
      // a deleted paragraph mark joins the paragraph to the next; a deleted row goes
      if (parent?.name === 'w:rPr' && parent.parent?.name === 'w:pPr' && parent.parent.parent)
        joins.push(parent.parent.parent)
      else if (parent?.name === 'w:trPr' && parent.parent) gone.push(parent.parent)
      removeEl(el)
    } else if (el.name === 'w:cellDel' && parent?.parent) gone.push(parent.parent)
    else if (MARKS.test(el.name) || RANGES.test(el.name)) removeEl(el)
  }
  for (const el of gone) removeEl(el)
  for (const p of joins.reverse()) join(p)
}

/**
 * A footnote or endnote whose every reference went with deleted or hidden text would keep its
 * text in its part, unseen; it goes too. Word's separators (`w:type`) stay.
 */
function dropUnreferencedNotes(pkg: Pkg): void {
  for (const kind of ['footnote', 'endnote']) {
    const used = new Set(
      roots(pkg, true)
        .flatMap((r) => walk(r))
        .filter((el) => el.name === `w:${kind}Reference`)
        .map((el) => attr(el, 'w:id')),
    )
    for (const part of pkg.targets(pkg.main, `${kind}s`))
      for (const note of named(pkg.xml(part), kind))
        if (
          !/^(separator|continuation)/.test(attr(note, 'w:type') ?? '') &&
          !used.has(attr(note, 'w:id'))
        )
          removeEl(note)
  }
}

export const wordRevisions: Handler = {
  inspect(pkg) {
    const list = revisions(pkg)
    const authors = new Map<string, number>()
    for (const el of list) {
      const name = attr(el, 'w:author') ?? ''
      authors.set(name, (authors.get(name) ?? 0) + 1)
    }
    return found(
      [...authors].map(([name, n]) => `${name || '?'} (${n})`),
      list.length,
    )
  },
  remove(pkg) {
    for (const root of roots(pkg, true)) accept(root)
    dropUnreferencedNotes(pkg)
  },
}

/**
 * Runs with direct hidden formatting. A run holding a field's code or character goes only with
 * its whole field, when every run of it is hidden (an index entry `XE "…"`): removing part of a
 * field would break it.
 */
function hiddenRuns(pkg: Pkg): El[] {
  const out = new Set<El>()
  for (const root of roots(pkg, true)) {
    const open: { runs: El[]; hidden: boolean }[] = []
    for (const run of walk(root).filter((el) => el.name === 'w:r')) {
      const hidden = on(child(child(run, 'w:rPr'), 'w:vanish'))
      const kinds = walk(run)
        .filter((k) => k.name === 'w:fldChar')
        .map((k) => attr(k, 'w:fldCharType'))
      if (kinds.includes('begin')) open.push({ runs: [], hidden: true })
      for (const field of open) {
        field.runs.push(run)
        field.hidden &&= hidden
      }
      const code = kinds.length || walk(run).some((k) => k.name === 'w:instrText')
      if (hidden && !code) out.add(run)
      if (kinds.includes('end')) {
        const field = open.pop()
        if (field?.hidden) for (const r of field.runs) out.add(r)
      }
    }
  }
  return [...out]
}

export const hiddenText: Handler = {
  inspect(pkg) {
    const runs = hiddenRuns(pkg)
    return found(runs.map((r) => textOf(r)).filter(Boolean), runs.length)
  },
  remove(pkg) {
    const paragraphs = new Set<El>()
    const holders = new Set<El>()
    for (const run of hiddenRuns(pkg)) {
      let p = run.parent
      while (p && p.name !== 'w:p') {
        if (p.name === 'w:fldSimple' || p.name === 'w:hyperlink') holders.add(p)
        p = p.parent
      }
      if (p) paragraphs.add(p)
      removeEl(run)
    }
    // a simple field or hyperlink whose runs were all hidden keeps its code or link otherwise
    for (const holder of holders) if (!walk(holder).some((k) => k.name === 'w:r')) removeEl(holder)
    // a paragraph left empty whose mark is hidden goes, when a paragraph follows
    for (const p of paragraphs) {
      const mark = child(child(child(p, 'w:pPr'), 'w:rPr'), 'w:vanish')
      const content = children(p).filter((k) => k.name !== 'w:pPr')
      if (on(mark) && !content.length && nextElement(p)?.name === 'w:p') removeEl(p)
    }
    dropUnreferencedNotes(pkg)
  },
}

const settingsPart = (pkg: Pkg) => pkg.targets(pkg.main, 'settings')[0]

/** Names on comments and tracked changes, other than Word's own anonymous `Author`. */
const authored = (pkg: Pkg) =>
  roots(pkg, true)
    .flatMap((r) => walk(r))
    .filter((el) => {
      const name = attr(el, 'w:author')
      return name !== undefined && name !== 'Author'
    })

function personal(pkg: Pkg) {
  const settings = settingsPart(pkg)
  const root = settings ? pkg.xml(settings) : null
  const vars = root ? named(root, 'docVar').filter((el) => el.name === 'w:docVar') : []
  const template = root ? child(root, 'w:attachedTemplate') : undefined
  const templateId = template && attr(template, 'r:id')
  const templateRel = templateId ? pkg.rels(settings!).find((r) => r.id === templateId) : undefined
  return { settings, root, vars, template, templateRel }
}

export const personalInfo: Handler = {
  inspect(pkg) {
    const { vars, template, templateRel } = personal(pkg)
    const names = [...new Set(authored(pkg).map((el) => attr(el, 'w:author')!))]
    const people = pkg.targets(pkg.main, 'people')
    return found([
      ...vars.map((v) => ({ field: 'variable' as const, text: attr(v, 'w:name') ?? '' })),
      ...(template
        ? [
            {
              field: 'template' as const,
              text: (templateRel?.target ?? '').split(/[\\/]/).pop() || '?',
            },
          ]
        : []),
      ...names.map((n) => ({ field: 'author' as const, text: n })),
      ...(people.length && !names.length ? people : []),
    ])
  },
  remove(pkg) {
    const { settings, root, vars, template } = personal(pkg)
    for (const v of vars) if (v.parent?.name === 'w:docVars') removeEl(v.parent)
    if (template) {
      const id = attr(template, 'r:id')
      if (id) pkg.dropRel(settings!, id)
      removeEl(template)
    }
    for (const el of authored(pkg)) {
      setAttr(el, 'w:author', 'Author')
      if (attr(el, 'w:initials') !== undefined) setAttr(el, 'w:initials', 'A')
    }
    for (const part of pkg.targets(pkg.main, 'people')) pkg.remove(part)
    if (root && !child(root, 'w:removePersonalInformation')) {
      const first = children(root).find(
        (k) => !['w:writeProtection', 'w:view', 'w:zoom'].includes(k.name),
      )
      const mark = make(root, '<w:removePersonalInformation/>')
      root.kids.splice(first ? root.kids.indexOf(first) : root.kids.length, 0, mark)
      touch(root)
    }
  },
}
