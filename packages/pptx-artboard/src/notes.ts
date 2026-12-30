// SPDX-License-Identifier: Apache-2.0
// Speaker notes, plain text in Slides, read from and typed into a notes page that keeps its
// own formatting (docs/spec/pptx-mapping.md, Notes).
import { createText } from '@gladoffice/artboard/model'
import { child, serialize } from '@gladoffice/ooxml-repair/xml'
import {
  getSlideNotes,
  notesPathForSlide,
  removeRelationshipAndCollectOwnedTarget,
  setSlideNotes,
  type OpenedPptx,
} from '@gladoffice/pptx-engine'
import { parseIn } from './carry'
import { bodyText, carryText } from './carry-text'

type Archive = OpenedPptx['archive']

/** the notes page of a slide, and the box on it that holds the notes; `text` as `bodyText` says */
function notesBox(archive: Archive, slidePath: string) {
  const path = notesPathForSlide(archive, slidePath)
  const xml = (path && archive.readText(path)) || ''
  for (const { 0: markup, index } of xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)) {
    if (!/<p:ph\b[^>]*\btype=["']body["']/.test(markup)) continue
    const box = parseIn(xml, markup)
    const body = box && child(box, 'p:txBody')
    const write = (now: string) =>
      archive.entries.set(
        path!,
        new TextEncoder().encode(xml.slice(0, index) + now + xml.slice(index + markup.length)),
      )
    return { path: path!, markup, box, body, text: body && bodyText(body), write }
  }
  return null
}

/** The notes of a slide: a soft break is a new line, empty lines at the end are left out. */
export function readNotes(archive: Archive, slidePath: string): string {
  const text = notesBox(archive, slidePath)?.text
  return text?.replaceAll('\v', '\n').replace(/\n+$/, '') ?? getSlideNotes(archive, slidePath)
}

/** Writes a slide's notes: typed into the notes it has, else as new ones. */
export function writeNotes(opened: OpenedPptx, index: number, text: string): void {
  const { path } = opened.deck.slides[index]!
  const page = notesBox(opened.archive, path)
  let carried = false
  if (page?.box && page.body && page.text) {
    const was = page.text.slice(0, -1).replaceAll('\v', '\n')
    // the empty lines at the end, which `readNotes` left out, stay there
    const now = text + /\n*$/.exec(was)![0]
    carried = carryText(
      page.body,
      createText({ text: now }),
      createText({ text: was }),
      () => undefined,
    )
    if (carried) page.write(serialize(page.box))
  }
  if (!carried) {
    setSlideNotes(opened, index, text)
    // the engine marks every note as Chinese, which PowerPoint's spelling check then goes by
    const made = notesBox(opened.archive, path)
    made?.write(made.markup.replaceAll(' lang="zh-CN"', ''))
  }
  if (page) {
    // Another shape on the same notes page can share the link.
    const current = opened.archive.readText(page.path)!
    const used = new Set([...current.matchAll(/\br:id\s*=\s*["']([^"']+)["']/g)].map((m) => m[1]))
    for (const [, id] of page.markup.matchAll(/<a:hlink\w+\b[^>]*\br:id\s*=\s*["']([^"']+)["']/g))
      if (!used.has(id)) removeRelationshipAndCollectOwnedTarget(opened.archive, page.path, id!)
  }
}
