// SPDX-License-Identifier: Apache-2.0
// PowerPoint's categories (docs/spec/office-hidden-data.md): comments (classic and
// modern), hidden slides, speaker notes.
import { attr } from '../xml'
import { dropPartTitles, dropUnnamedPeople, found, named, type Handler } from './common'
import { removeEl, textOf, type Pkg } from './pkg'
import type { HiddenItem } from './types'

interface Slide {
  number: number
  id: string
  part: string
}

function slides(pkg: Pkg): Slide[] {
  const rels = pkg.rels(pkg.main)
  return named(pkg.xml(pkg.main), 'sldId')
    .filter((el) => el.name === 'p:sldId')
    .map((el, i) => ({
      number: i + 1,
      id: attr(el, 'id') ?? '',
      part: rels.find((r) => r.id === attr(el, 'r:id'))?.part ?? '',
    }))
    .filter((s) => pkg.has(s.part))
}

const label = (s: Slide, text: string): HiddenItem => ({ slide: s.number, text: text.trim() })

const slideComments = (pkg: Pkg) =>
  slides(pkg).flatMap((s) =>
    pkg
      .targets(s.part, 'comments')
      .flatMap((p) => named(pkg.xml(p), 'cm'))
      .map((cm) => label(s, textOf(cm))),
  )

const authorLists = (pkg: Pkg) =>
  ['commentAuthors', 'authors'].flatMap((type) => pkg.targets(pkg.main, type))

/** The comment authors, listed when no comment is left to name them (their slide went). */
const authors = (pkg: Pkg) =>
  authorLists(pkg).flatMap((p) =>
    named(pkg.xml(p), 'cmAuthor', 'author').map((a) => ({
      field: 'author' as const,
      text: attr(a, 'name') ?? '',
    })),
  )

export const slideCommentsHandler: Handler = {
  inspect: (pkg) => {
    const list = slideComments(pkg)
    return found(list.length ? list : authors(pkg))
  },
  remove(pkg) {
    for (const s of slides(pkg)) for (const p of pkg.targets(s.part, 'comments')) pkg.remove(p)
    for (const p of authorLists(pkg)) pkg.remove(p)
  },
}

const hidden = (pkg: Pkg) =>
  slides(pkg).filter((s) => {
    const root = pkg.xml(s.part)
    return !!root && /^(0|false)$/.test(attr(root, 'show') ?? '')
  })

export const hiddenSlides: Handler = {
  inspect: (pkg) => found(hidden(pkg).map((s) => label(s, textOf(pkg.xml(s.part)!)))),
  remove(pkg) {
    const gone = hidden(pkg)
    const ids = new Set(gone.map((s) => s.id))
    for (const s of gone) pkg.remove(s.part)
    // sections name slides by id (the slide list's own entries go with their relationship)
    for (const el of named(pkg.xml(pkg.main), 'sldId'))
      if (el.name !== 'p:sldId' && ids.has(attr(el, 'id') ?? '')) removeEl(el)
    dropPartTitles(pkg)
    dropUnnamedPeople(
      pkg,
      authorLists(pkg),
      slides(pkg).flatMap((s) => pkg.targets(s.part, 'comments')),
      ['authorId'],
    )
  },
}

const notesPages = (pkg: Pkg) =>
  slides(pkg).flatMap((s) => pkg.targets(s.part, 'notesSlide').map((part) => ({ s, part })))

/** A notes page's item: its text, else whether it holds pictures (or a picture fill). */
function notesItem(pkg: Pkg, s: Slide, part: string): HiddenItem | undefined {
  const root = pkg.xml(part)
  const item = label(s, root ? textOf(root) : '')
  if (item.text) return item
  return named(root, 'blip', 'graphicFrame').length ? { ...item, pictures: true } : undefined
}

export const notes: Handler = {
  inspect: (pkg) =>
    found(
      notesPages(pkg)
        .map(({ s, part }) => notesItem(pkg, s, part))
        .filter((item) => item !== undefined),
    ),
  remove(pkg) {
    for (const { part } of notesPages(pkg)) pkg.remove(part)
  },
}
