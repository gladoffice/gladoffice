// SPDX-License-Identifier: Apache-2.0
// My templates (docs/spec/editors.md, My templates (Slides)): a deck's style saved as a
// template of the user's own, kept with their other editor data.
import type { ArtboardDocument, CanvasElement, Page, Template } from '../../types'
import { documentColors } from '../../utils/color'
import { uid } from '../../utils/id'
import { copyPages } from '../../utils/resize'
import type { EditorStorage } from '../config'

export const MY_TEMPLATES_KEY = 'artboard.my-templates'
export const MAX_MY_TEMPLATES = 30

/** the user's templates, newest first (loaded once per editor) */
class MyTemplates {
  list = $state.raw<Template[]>([])
  loaded = $state(false)
}
export const myTemplates = new MyTemplates()

/**
 * a slide's elements as a template keeps them: no video or audio, pictures as empty frames,
 * and none of the user's own properties (`custom`: templates never carry them)
 */
function styleOnly(els: CanvasElement[]): CanvasElement[] {
  return els.flatMap((own): CanvasElement[] => {
    const { custom: _custom, ...el } = own
    if (el.type === 'media') return []
    if (el.type === 'group') return [{ ...el, children: styleOnly(el.children) }]
    // the master's pictures (a logo) are part of the design
    if (el.type === 'image' && !el.master) {
      const { zoom: _zoom, equation: _equation, ...frame } = el
      return [{ ...frame, src: '' }]
    }
    return [el]
  })
}

/** The deck as a template: its visible slides as sample pages (PowerPoint's Save as Template). */
export function templateFromDeck(doc: ArtboardDocument, name: string): Template {
  const visible = doc.pages.filter((page) => !page.hidden)
  const pages = copyPages({ width: doc.width, height: doc.height, pages: visible }).map(
    (page): Page => {
      const { notes: _n, comments: _c, hidden: _h, layout: _l, custom: _m, ...kept } = page
      return { ...kept, elements: styleOnly(page.elements) }
    },
  )
  return {
    id: `my-${uid()}`,
    name: name.trim() || doc.name,
    category: 'presentation',
    tags: [],
    width: doc.width,
    height: doc.height,
    palette: documentColors(doc).slice(0, 5),
    pageCount: pages.length,
    pages,
  }
}

/** Read the user's templates from the store (once). */
export async function loadMyTemplates(storage: EditorStorage | undefined): Promise<void> {
  if (myTemplates.loaded) return
  const list = await (storage?.get<Template[]>(MY_TEMPLATES_KEY, []) ?? Promise.resolve([])).catch(
    () => [],
  )
  if (myTemplates.loaded) return
  myTemplates.list = Array.isArray(list) ? list : []
  myTemplates.loaded = true
}

async function store(storage: EditorStorage | undefined, list: Template[]): Promise<void> {
  myTemplates.list = list
  // without a store (or with it full) they last this session
  await storage?.set(MY_TEMPLATES_KEY, list).catch(() => undefined)
}

/** Keep a template first in the list; the oldest beyond the limit go. */
export async function saveMyTemplate(
  storage: EditorStorage | undefined,
  template: Template,
): Promise<Template> {
  await loadMyTemplates(storage)
  await store(storage, [template, ...myTemplates.list].slice(0, MAX_MY_TEMPLATES))
  return template
}

export async function deleteMyTemplate(
  storage: EditorStorage | undefined,
  id: string,
): Promise<void> {
  await loadMyTemplates(storage)
  await store(
    storage,
    myTemplates.list.filter((template) => template.id !== id),
  )
}
