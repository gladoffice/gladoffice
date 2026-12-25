// SPDX-License-Identifier: Apache-2.0
// My templates (docs/spec/editors/design-slides-more.md, My templates (Slides)): a deck's
// style saved as a template of the user's own, as a file and as a browser copy.
import { GLADOFFICE_MIME } from '../../export/formats'
import { gladLossNotice } from '../../export/pptx-notice'
import { forgetTemplate } from '../../gallery/templateCache'
import { resolveKind } from '../../export/html/kind'
import { t } from '../../i18n'
import type { ArtboardDocument, CanvasElement, Page, Template } from '../../types'
import { documentColors } from '../../utils/color'
import { docFromTemplate, gladofficeFileName } from '../../utils/factory'
import { uid } from '../../utils/id'
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import { copyPages } from '../../utils/resize'
import type { EditorConfig, EditorStorage } from '../config'
import { errorToast, toast } from '../overlays.svelte'
import { ui } from '../uiState.svelte'

const MY_TEMPLATES_KEY = 'artboard.my-templates'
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

/**
 * The deck as a template: its visible slides as sample pages (PowerPoint's Save as Template).
 * `id` keeps a template's own (one read back from its file).
 */
export function templateFromDeck(
  doc: ArtboardDocument,
  name: string,
  id = `my-${uid()}`,
): Template {
  const visible = doc.pages.filter((page) => !page.hidden)
  const pages = copyPages({ width: doc.width, height: doc.height, pages: visible }).map(
    (page): Page => {
      const { notes: _n, comments: _c, hidden: _h, layout: _l, custom: _m, ...kept } = page
      return { ...kept, elements: styleOnly(page.elements) }
    },
  )
  return {
    id,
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

/**
 * What the store holds (docs/spec/editors/design-slides-more.md, My templates, Storage): the
 * templates' `.glad` decks as base64, newest first; before the format freeze, Template[].
 */
const STORE_VERSION = 1
type Stored = { v: number; files: string[] } | Template[] | null

/** each template's stored file, by id (made once per template) */
const files = new Map<string, string>()
/** a newer version's store: shown as empty and never written over */
let newerStore = false

/** a template as its `.glad` file, base64 */
async function fileOf(template: Template): Promise<string> {
  const { writeGlad } = await import('../../export/glad-package')
  return toBase64(await writeGlad(docFromTemplate(template)))
}

/** a stored file as a template (its id the deck's `template`), or null when it does not read */
async function templateOf(file: string): Promise<Template | null> {
  try {
    const { readGlad } = await import('../../export/glad-package')
    const doc = await readGlad(fromBase64(file))
    return templateFromDeck(doc, doc.name, doc.template ?? `my-${uid()}`)
  } catch {
    return null
  }
}

/** Read the user's templates from the store (once); a list from before is converted. */
export async function loadMyTemplates(storage: EditorStorage | undefined): Promise<void> {
  if (myTemplates.loaded) return
  files.clear()
  newerStore = false
  const stored = await (
    storage?.get<Stored>(MY_TEMPLATES_KEY, null) ?? Promise.resolve(null)
  ).catch(() => null)
  let list: Template[] = []
  if (Array.isArray(stored))
    list = stored // from before the freeze: converted below
  else if (stored && stored.v > STORE_VERSION) newerStore = true
  else if (stored)
    for (const file of stored.files) {
      const template = await templateOf(file)
      if (!template) continue
      files.set(template.id, file)
      list.push(template)
    }
  if (myTemplates.loaded) return
  myTemplates.list = list
  myTemplates.loaded = true
  if (Array.isArray(stored)) await store(storage, list)
}

async function store(storage: EditorStorage | undefined, list: Template[]): Promise<void> {
  myTemplates.list = list
  if (newerStore) return
  for (const template of list)
    if (!files.has(template.id)) files.set(template.id, await fileOf(template))
  const value = { v: STORE_VERSION, files: list.map((template) => files.get(template.id)!) }
  // without a store (or with it full) they last this session
  await storage?.set(MY_TEMPLATES_KEY, value).catch(() => undefined)
}

/** Keep a template first in the list; the oldest beyond the limit go. */
export async function saveMyTemplate(
  storage: EditorStorage | undefined,
  template: Template,
): Promise<Template> {
  await loadMyTemplates(storage)
  // one of the same id (its file opened again) is replaced
  const others = myTemplates.list.filter((own) => own.id !== template.id)
  files.delete(template.id)
  // the previews show the new version, not the one loaded before
  forgetTemplate(template.id)
  await store(storage, [template, ...others].slice(0, MAX_MY_TEMPLATES))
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

/**
 * Save as template: the deck's template in My templates and as a `.glad` file through the
 * export path (picker, desktop dialog or download), `<name> template.glad`. The browser
 * copy is kept though the file is not written (the picker closed, a failure).
 */
export async function saveAsTemplate(
  config: Pick<EditorConfig, 'storage' | 'saveExport'>,
  doc: ArtboardDocument,
  name: string,
): Promise<Template> {
  const template = templateFromDeck(doc, name)
  const cached = saveMyTemplate(config.storage, template)
  const { writeGlad } = await import('../../export/glad-package')
  const resets: string[] = []
  const bytes = await writeGlad(docFromTemplate(template), undefined, { resets })
  await cached
  const saved = t('Saved as a template: {name}', { name: template.name })
  toast([saved, gladLossNotice(resets)].filter(Boolean).join('. '))
  try {
    await config.saveExport(
      new Blob([bytes as BlobPart], { type: GLADOFFICE_MIME }),
      gladofficeFileName(`${template.name} template`),
    )
  } catch (error) {
    errorToast(
      t('Export failed: {error}', { error: error instanceof Error ? error.message : '' }),
      error,
    )
  }
  return template
}

/**
 * Open template file…: a `.glad` deck as one of My templates (first in the list; a file
 * saved from it keeps its id), shown on the template library's preview page with its
 * choices. Anything else shows "Could not load template" and changes nothing.
 */
export async function applyTemplateFile(
  storage: EditorStorage | undefined,
  file: Blob,
): Promise<void> {
  let template: Template
  try {
    const { readGlad } = await import('../../export/glad-package')
    const doc = await readGlad(new Uint8Array(await file.arrayBuffer()))
    if (resolveKind(doc) !== 'deck') throw new Error('Not a presentation')
    template = templateFromDeck(doc, '', doc.template?.startsWith('my-') ? doc.template : undefined)
  } catch (error) {
    errorToast(t('Could not load template'), error)
    return
  }
  await saveMyTemplate(storage, template)
  ui.templateLibrary = { id: template.id }
}
