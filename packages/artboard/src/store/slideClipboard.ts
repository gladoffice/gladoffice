// SPDX-License-Identifier: Apache-2.0
// Copied slides (docs/spec/editors.md, Slides rail): kept in this frame and shared with
// the other editor frames of the app (same origin), so a slide pastes into another deck.
import { sharedCopy } from '@gladoffice/platform/shared-copy'
import { resolveKind } from '../export/html/kind'
import { layoutsOf } from '../layouts/layouts'
import { hidesGraphics, masterGraphicsFor } from '../masters/masters'
import { hideBackgroundGraphics } from '../utils/background'
import { cloneElements } from '../utils/factory'
import { forEachElement } from '../utils/pages'
import { copiedIds, copyPages, resizePageContent } from '../utils/resize'
import type { ArtboardDocument, CanvasElement, Page, SlideLayout } from '../types'
import { copiedElements } from './shared-copy'

interface CopiedSlides {
  /** as `copiedElements` has them, for the system clipboard */
  id: string
  text: string
  pages: Page[]
  /** the source deck's page size, to scale into a deck of another size */
  width: number
  height: number
  /** the source deck's id: its layout ids name its own layouts, not another deck's
   * (absent when an older frame of the app copied them) */
  deck?: string
  /** the source deck's layouts, by id and name (a paste maps them by name) */
  layouts?: Pick<SlideLayout, 'id' | 'name'>[]
}

const slidesCopy = sharedCopy<CopiedSlides>('gladoffice-slides')
export const { get: copiedSlides, set: copySlides, clear: dropCopiedSlides } = slidesCopy

/** What the objects on the copied slides `id` take along. Beside the slides, as it is read from the
 * file after the copy: a paste before that has none (docs/spec/pptx-mapping.md, Objects of a
 * pasted slide) */
const objectsCopy = sharedCopy<{ id: string; objects: SlideObjects }>('gladoffice-slide-objects')
/** the `extensions` of a pasted object, by the id of the element it was copied from */
export type SlideObjects = Record<string, CanvasElement['extensions']>
export type ReadObjects = (pages: Page[]) => Promise<SlideObjects>

/** Shares what `read` finds for the slides just copied, when they have an object of a file */
export async function copyObjects(read: ReadObjects | null) {
  objectsCopy.clear()
  const { id, pages } = copiedSlides()!
  let marked = false
  for (const page of pages) forEachElement(page, (el) => void (marked ||= !!el.extensions))
  const objects = marked && (await read?.(pages).catch(() => null))
  if (objects && copiedSlides()?.id === id) objectsCopy.set({ id, objects })
}

/** what was copied last here, slides or elements (copying elements drops the slides) */
export const lastCopy = () => (copiedSlides() ? slidesCopy : copiedElements)

/**
 * The layout of this deck a pasted slide is on. Layout ids belong to their deck (an
 * imported deck's are its part paths, which unrelated decks share): in its own deck a
 * slide keeps its layout; from another deck, Paste puts it on this deck's layout of the
 * same name, and Keep Source Formatting on none, as nothing here is its layout.
 */
function pastedLayout(
  id: string | undefined,
  from: CopiedSlides,
  d: ArtboardDocument,
  mode: 'theme' | 'source',
): string | undefined {
  const ours = layoutsOf(d)
  if (from.deck === d.id) return ours.some((l) => l.id === id) ? id : undefined
  if (mode === 'source') return undefined
  const name = from.layouts?.find((l) => l.id === id)?.name
  if (name === undefined) return undefined
  const named = ours.filter((l) => l.name === name)
  return (named.find((l) => l.id === id) ?? named[0])?.id
}

/** the copied slides as they paste after slide `i` of `d` (`pastePages` has the modes) */
export function pastedPages(
  slides: CopiedSlides,
  d: ArtboardDocument,
  i: number,
  mode: 'theme' | 'source',
): Page[] {
  const here = d.pages[i] ?? d.pages[0]!
  const shared = objectsCopy.get()
  const objects = shared?.id === slides.id ? shared.objects : {}
  return copyPages(slides).map((copy, index) => {
    const p = slides.pages[index]!
    // an article cut and pasted in its website is the same article
    if (
      p.post &&
      slides.deck === d.id &&
      !d.pages.some(({ id, post }) => id === p.id || (post?.slug && post.slug === p.post!.slug))
    )
      copy.post = JSON.parse(JSON.stringify(p.post)) as NonNullable<Page['post']>
    // a slide that is still here is copied in the file, with all it has
    if (!d.pages.some((page) => page.id === p.id))
      forEachElement(copy, (el) => {
        const extensions = objects[copiedIds.get(el.id)!]
        if (extensions) el.extensions = extensions
      })
    resizePageContent(copy, slides, d, resolveKind(d) === 'deck')
    if (mode === 'theme') {
      // (JSON: the destination slide is a draft, which structuredClone refuses)
      copy.background = JSON.parse(JSON.stringify(here.background)) as Page['background']
      if (here.backgroundImage)
        copy.backgroundImage = JSON.parse(JSON.stringify(here.backgroundImage)) as NonNullable<
          Page['backgroundImage']
        >
      else delete copy.backgroundImage
    }
    const layout = pastedLayout(copy.layout, slides, d, mode)
    if (layout) copy.layout = layout
    else delete copy.layout
    // the background graphics of its layout here, else those of slide `i`
    if (mode === 'theme') {
      copy.elements = [
        ...((layout ? masterGraphicsFor(d, layout) : undefined) ??
          cloneElements(here.elements.filter((e) => e.master))),
        ...copy.elements.filter((e) => !e.master),
      ]
      if (hidesGraphics(p)) hideBackgroundGraphics(d, copy, true)
    }
    return copy
  })
}
