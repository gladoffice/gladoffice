// SPDX-License-Identifier: Apache-2.0
// Pictures follow the style (docs/spec/editors.md, Pictures for a style › Changing the
// style): when a document changes style, the pictures that came from its template take the
// pictures the library ranks for the new style, copied into the document before the
// restyle commits, so the whole change is one undo step. The user's own pictures, and
// pictures they chose by hand, stay.
import type { PictureLibrary } from '../components/config'
import type { StyleBrowse } from '../stylepicker/types'
import type { ArtboardDocument, CanvasElement } from '../types'
import { fillPictureSlots, pictureSlots } from '../utils/pictureSlots'
import { SIMILAR_STYLES } from '../stylepicker/templatePictures'

/** What following the style needs from the host. */
export interface PictureFollow {
  library: PictureLibrary
  /** the picker's browse data, for similar styles; none ranks the style's own first */
  browse?: () => Promise<Pick<StyleBrowse, 'similar'> | undefined>
  /** a picture copied into the document: its data URL (default: fetched and read) */
  inline?: (url: string) => Promise<string>
}

async function fetchInline(url: string): Promise<string> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  const blob = await response.blob()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

/** the library pictures shown by images that are not slots */
function shownOutside(doc: ArtboardDocument, slots: ReadonlySet<string>): string[] {
  const out = new Set<string>()
  const visit = (elements: CanvasElement[]) => {
    for (const el of elements) {
      if (el.type === 'image' && el.picture && !slots.has(el.id)) out.add(el.picture)
      if (el.type === 'group') visit(el.children)
    }
  }
  for (const page of doc.pages) visit(page.elements)
  return [...out]
}

/**
 * `doc` with its template pictures chosen for `style` (a copy), or `doc` itself when the
 * user turned "Also change pictures" off, it has no slots or nothing changes. A picture
 * that cannot be fetched leaves its slot as it is; a library that cannot load rejects.
 */
export async function followStylePictures(
  doc: ArtboardDocument,
  style: string,
  follow: PictureFollow,
): Promise<ArtboardDocument> {
  if (doc.stylePictures?.off) return doc
  const refs = pictureSlots({
    pages: doc.pages,
    width: doc.width,
    height: doc.height,
    ...(doc.stylePictures?.styles ? { styles: doc.stylePictures.styles } : {}),
  })
  if (!refs.length) return doc
  const browse = await follow.browse?.().catch(() => undefined)
  const choices = await follow.library.choose(
    refs.map((ref) => ref.slot),
    style,
    {
      seed: doc.stylePictures?.seed ?? doc.id,
      exclude: shownOutside(doc, new Set(refs.map((ref) => ref.id))),
      ...(browse ? { similar: (id: string) => browse.similar(id, SIMILAR_STYLES) } : {}),
    },
  )
  // what each slot shows now: an unchanged choice is left as it is
  const current = new Map<string, string | undefined>()
  const visit = (elements: CanvasElement[]) => {
    for (const el of elements) {
      if (el.type === 'image') current.set(el.id, el.picture)
      if (el.type === 'group') visit(el.children)
    }
  }
  for (const page of doc.pages) visit(page.elements)
  const changed = choices.map((choice, i) =>
    choice && (choice.name !== current.get(refs[i]!.id) || choice.reused) ? choice : null,
  )
  const names = [...new Set(changed.flatMap((choice) => (choice ? [choice.name] : [])))]
  if (!names.length) return doc
  const inline = follow.inline ?? fetchInline
  const copied = new Map<string, string>()
  await Promise.all(
    names.map(async (name) => {
      const src = await inline(follow.library.url(name)).catch(() => undefined)
      if (src) copied.set(name, src)
    }),
  )
  const fetched = changed.map((choice) => (choice && copied.has(choice.name) ? choice : null))
  if (!fetched.some(Boolean)) return doc
  return fillPictureSlots(doc, refs, fetched, (name) => copied.get(name)!)
}
