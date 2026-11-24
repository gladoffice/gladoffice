// SPDX-License-Identifier: Apache-2.0
// PowerPoint's categories (docs/spec/office-hidden-data.md): comments (classic and
// modern), hidden slides, speaker notes.
import { attr } from '../xml'
import { dropPartTitles, found, named, type Handler } from './common'
import { removeEl, textOf, type Pkg } from './pkg'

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

const label = (s: Slide, text: string) => `slide ${s.number}: ${text.trim()}`

const slideComments = (pkg: Pkg) =>
  slides(pkg).flatMap((s) =>
    pkg
      .targets(s.part, 'comments')
      .flatMap((p) => named(pkg.xml(p), 'cm'))
      .map((cm) => label(s, textOf(cm))),
  )

export const slideCommentsHandler: Handler = {
  inspect: (pkg) => found(slideComments(pkg)),
  remove(pkg) {
    for (const s of slides(pkg)) for (const p of pkg.targets(s.part, 'comments')) pkg.remove(p)
    for (const type of ['commentAuthors', 'authors'])
      for (const p of pkg.targets(pkg.main, type)) pkg.remove(p)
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
  },
}

const notesPages = (pkg: Pkg) =>
  slides(pkg).flatMap((s) => pkg.targets(s.part, 'notesSlide').map((part) => ({ s, part })))

export const notes: Handler = {
  inspect: (pkg) =>
    found(
      notesPages(pkg)
        .map(({ s, part }) => label(s, textOf(pkg.xml(part)!)))
        .filter((item) => !item.endsWith(': ')),
    ),
  remove(pkg) {
    for (const { part } of notesPages(pkg)) pkg.remove(part)
  },
}
