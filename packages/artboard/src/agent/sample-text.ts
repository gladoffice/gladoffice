// SPDX-License-Identifier: Apache-2.0
// What a document still has of the template it was made from (docs/spec/ai.md, Sample text is
// never the result): its sample texts, its contact details and its pictures still in place,
// and the user's own words in a write_content input. Moved out of ./surface.ts, which
// re-exports `sampleTextOf`.
import type { ArtboardDocument, CanvasElement, Page } from '../types'
import { forEachElement } from '../utils/pages'
import { templatePictures } from './design-check'

/**
 * What `doc` still has of `template`'s sample content: the texts that still read as a
 * sample text and are not among `own` (the user's), page, id and the text cut to 60
 * characters, the first 12; the template's contact details; its pictures still in place.
 */
export function sampleTextOf(
  doc: Pick<ArtboardDocument, 'pages'>,
  template: Pick<ArtboardDocument, 'pages'>,
  own: ReadonlySet<string> = new Set(),
) {
  const textsOf = (page: Page) => {
    const out: string[] = []
    forEachElement(page, (el) => {
      if (el.type === 'text' && !el.master) out.push(el.text.trim())
    })
    return out
  }
  const samples = new Set(template.pages.flatMap(textsOf).filter((t) => t && !own.has(t)))
  const texts: { page: number; id: string; text: string }[] = []
  doc.pages.forEach((page, index) =>
    forEachElement(page, (el) => {
      if (el.type === 'text' && !el.master && samples.has(el.text.trim()))
        texts.push({ page: index, id: el.id, text: el.text.trim().slice(0, 60) })
    }),
  )
  return {
    ...(texts.length ? { sampleText: { count: texts.length, texts: texts.slice(0, 12) } } : {}),
    ...templateContacts(doc, template, own),
    ...templatePictures(doc as ArtboardDocument),
  }
}

/** an e-mail address, a web address or a phone number in a text or a link */
const CONTACT =
  /[\w.+-]+@[\w-]+(?:\.[\w-]+)+|(?:https?:\/\/|www\.)[^\s"'<>)]+|\+?\d[\d ().-]{6,}\d/g

/**
 * The template's own contact details (an address, a site, a phone number) still in a text
 * or a link of `doc`, inside words that are otherwise the user's: page, id and the detail.
 */
function templateContacts(
  doc: Pick<ArtboardDocument, 'pages'>,
  template: Pick<ArtboardDocument, 'pages'>,
  own: ReadonlySet<string>,
) {
  const where = (el: CanvasElement) =>
    [el.type === 'text' ? el.text : '', el.link && 'url' in el.link ? el.link.url : ''].join(' ')
  const theirs = new Set<string>()
  for (const page of template.pages)
    forEachElement(page, (el) => {
      for (const found of where(el).match(CONTACT) ?? []) theirs.add(found)
    })
  const mine = [...own].join(' ')
  const left: { page: number; id: string; contact: string }[] = []
  doc.pages.forEach((page, index) =>
    forEachElement(page, (el) => {
      if (el.type === 'text' && el.master) return
      const text = where(el)
      for (const contact of theirs)
        if (text.includes(contact) && !mine.includes(contact))
          left.push({ page: index, id: el.id, contact })
    }),
  )
  return left.length
    ? {
        templateContacts: {
          contacts: left.slice(0, 12),
          hint: "The template's own contact details: replace them with the user's (setText, setLink) or remove them; never keep them.",
        },
      }
    : {}
}

/** every string of a value: the user's own words in a write_content input */
export function wordsOf(value: unknown, out = new Set<string>()): Set<string> {
  if (typeof value === 'string') out.add(value.trim())
  else if (Array.isArray(value)) for (const v of value) wordsOf(v, out)
  else if (value && typeof value === 'object') for (const v of Object.values(value)) wordsOf(v, out)
  return out
}
