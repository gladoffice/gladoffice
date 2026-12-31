// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Modified by GladOffice.
// Using a template here: the template library's choices and its pages' buttons
// (docs/spec/template-semantics.md, Keeping content), each one undo step.
import type { ArtboardDocument, Page, Template } from '../../types'
import { editor } from '../../store/editorStore.svelte'
import { locale, t } from '../../i18n'
import { inlineTemplateImages, inlineTemplatePage } from '../../utils/inlineImages'
import type { EditorConfig, TemplateLibrary } from '../config'
import { toastWithUndo } from '../actions'
import { errorToast, missingPictures, toast } from '../overlays.svelte'
import { copyPages } from '../../utils/resize'
import { resolveKind } from '../../export/html/kind'
import { sampleId } from '../../utils/sample'
import {
  holdsContent,
  keepInTemplate,
  putKept,
  takeTemplate,
  templateFor,
} from '../../utils/take-template'
import { docKindFor, kindFamily } from '../../utils/pages'
import { docFromTemplate } from '../../utils/factory'
import { templateApplied, templateMusicFor } from '../../utils/template-sound'
import { videoTemplateTaken } from '../template-taken'
import { endGestures } from '../../store/end-gestures'
import type { TemplateMode } from '../library/choices'

/** the template the document was made from, of the editor's library, My templates in it */
export async function ownTemplate({
  templates,
  storage,
}: Pick<EditorConfig, 'templates' | 'storage'>): Promise<Template | null> {
  const id = editor.doc.template
  if (!id || !templates) return null
  const [{ loadMyTemplates, myTemplates }, { editorLibrary }] = await Promise.all([
    import('./myTemplates.svelte'),
    import('../library/scope'),
  ])
  await loadMyTemplates(storage)
  const library = editorLibrary(templates, 'deck', myTemplates.list)
  return library.index.some((summary) => summary.id === id)
    ? library.load(id, locale.current)
    : null
}

/** opens a document in a new tab (the host's openNew, `EditorConfig.onCreateDocument`) */
type OpenNew = (
  doc: ArtboardDocument,
  options?: { untitled?: boolean; late?: boolean },
) => void | Promise<void>

/**
 * "New file": the template as a new document in a new tab, as New from template makes it
 * (`docFromTemplate`); this document is left as it is. A video's library music is
 * rendered into it first, as the CLI does (docs/spec/video.md, 1).
 */
async function openAsNew(template: Template, openNew: OpenNew, late = false) {
  const doc = docFromTemplate(template)
  const music = templateMusicFor(doc, template)
  if (music.length) {
    const [{ editorTemplateMusic }, { templatePieceAudio }] = await Promise.all([
      import('../video/template-music'),
      import('../../agent/video-audio'),
    ])
    const { clips, failed } = await editorTemplateMusic(music, templatePieceAudio(music))
    doc.audio = [...(doc.audio ?? []), ...clips]
    if (failed) toast(t('The music could not be added.'))
  }
  // "Untitled …" of its kind in the new tab, never the template's name (shell.md, Names
  // never come from a template)
  doc.name = editor.untitledName
  await openNew(doc, { untitled: true, ...(late ? { late: true } : {}) })
}

function applyTemplate(template: Template, mode: 'page' | 'add' | 'design') {
  if (mode === 'design') {
    // a video's library music from the template is rendered after (docs/spec/video.md, 1)
    const music = templateMusicFor(editor.doc, template)
    // undoable, unlike loading a new document
    const before = editor.doc
    editor.mapDocument((d) => takeTemplate(d, template))
    videoTemplateTaken(music, { token: templateApplied(), base: editor.doc })
    if (editor.doc !== before) editor.opened++ // replaced whole: its kind's fit (comeUp)
    editor.setPageIndex(0)
  } else {
    // template pages with fresh ids (links follow), re-laid-out for the open design's size
    const pages = copyPages(template, editor.doc, sampleId)
    editor.insertPages(pages, editor.pageIndex, mode === 'page')
  }
}

/**
 * The tab may still change: the shell makes an editor frame inert while its file is edited in
 * another window (docs/spec/shell.md, Same file in several windows), as it blocks the user's
 * own edits; a template whose slow part ends after that is not applied here.
 */
const writable = () => !document.body.inert

/** a template the tab can no longer take: opened as a new file when the host can, else said */
async function refusedHere(template: Template, openNew?: OpenNew) {
  // late: the shell's rule for refused items decides whether it shows (review r6)
  if (openNew) await openAsNew(template, openNew, true)
  else toast(t('Could not load template'))
}

/**
 * Keep the document's content in the template's design (docs/spec/template-semantics.md,
 * Keeping content), every page or one (`only`), in one undo step; `layout` takes that
 * template page instead of the best fit (One template page). Pretext and the template's
 * fonts load first, so text is fitted before it is drawn. Outside a deck, text with no slot
 * goes to new pages (there are no notes to see). Every page takes the template's style as
 * the agent's apply_template does (keepInTemplate, The template's style).
 */

async function keepContent(template: Template, only?: number, openNew?: OpenNew, layout?: number) {
  const [keep, { keepFitted }, { layoutRefused }] = await Promise.all([
    import('../../keep/apply'),
    import('../../keep/measure'),
    import('../../keep/template-page'),
  ])
  const spill = resolveKind(editor.doc) !== 'deck'
  const result = await keepFitted((measurer) =>
    editor.masterView || (only !== undefined && layoutRefused(editor.doc, only))
      ? null
      : keep.keepContent(editor.doc, template, {
          only,
          spill,
          ...(layout !== undefined ? { layout } : {}),
          ...(measurer ? { measurer } : {}),
        }),
  )
  if (!result) return null
  if (!writable()) {
    await refusedHere(template, openNew)
    return null
  }
  const before = editor.doc
  editor.mapDocument((d) => {
    if (only === undefined) keepInTemplate(d, result.pages, template.id)
    else putKept(d, result.pages, only)
  })
  // the whole design was replaced (not the same again): its kind's fit
  if (only === undefined && editor.doc !== before) editor.opened++
  editor.checkTextFit(result.fit)
  return result
}

/**
 * "Back to the template's design" (docs/spec/editors.md, Changing design items): the
 * engine cannot take design items off, so the template the document was made from is
 * applied again keeping the content, which takes the items off in the same undo step.
 * False when there is nothing to go back to (no source template or library, Slide
 * Master view).
 */
export async function restoreDesign(library: TemplateLibrary | undefined): Promise<boolean> {
  const id = editor.doc.template
  if (!id || !library || editor.masterView) return false
  endGestures(editor)
  const template = await inlineTemplateImages(
    await library.load(id, locale.current),
    fetch,
    missingPictures,
  )
  return !!(await keepContent(template))
}

/** what applying a template did, for its toast */
function appliedMessage({ placed, added }: { placed: number; added: number }): string {
  if (added && placed)
    return t(
      'Template applied. Text with no place in it is on new pages: {pages}. Images or objects kept at their size: {placed}.',
      { pages: added, placed },
    )
  if (added)
    return t('Template applied. Text with no place in it is on new pages: {count}.', {
      count: added,
    })
  if (placed)
    return t('Template applied. Images or objects with no frame, kept at their size: {count}.', {
      count: placed,
    })
  return t('Template applied')
}

/** the template as this document takes it, with its pictures inlined, as the document keeps them */
const inlined = async (template: Template) =>
  inlineTemplateImages(await templateFor(editor.doc, template), fetch, missingPictures)

/**
 * Use `template` (as the library's preview shows it: in the language it chose) in the way
 * the preview page's choice says (`templateChoices`; `design` also for its one "Use this
 * template" on an empty document). False when nothing was applied.
 */
export async function useTemplate(
  shown: Template,
  mode: TemplateMode,
  openNew?: OpenNew,
): Promise<boolean> {
  if (editor.masterView) return false
  let template: Template
  try {
    template = await inlined(shown)
  } catch (error) {
    errorToast(t('Could not load template'), error)
    return false
  }
  if (mode === 'new') {
    if (!openNew) return false
    await openAsNew(template, openNew)
    return true
  }
  if (editor.masterView) return false
  if (mode === 'keep' || mode === 'keep-page') {
    const result = await keepContent(
      template,
      mode === 'keep-page' ? editor.pageIndex : undefined,
      openNew,
    )
    if (!result) return false
    toastWithUndo(appliedMessage(result), result.placed ? 8000 : undefined)
    return true
  }
  // the file taken by another window while the template loaded: never applied here
  if (!writable()) {
    await refusedHere(template, openNew)
    return false
  }
  applyTemplate(template, mode)
  toastWithUndo(t('Template applied'))
  return true
}

/**
 * Add this page (One template page): page `n` with its sample content after the current
 * page, or in place of an empty one unless `replaceEmpty` is false (the New slide menu's
 * From this template); one undo step.
 */
export async function addPageFrom(
  shown: Template,
  n: number,
  replaceEmpty = true,
): Promise<boolean> {
  if (editor.masterView || !shown.pages[n]) return false
  // the page it was asked on, whichever page is shown when the pictures are in
  const asked = editor.doc.pages[editor.pageIndex]?.id
  endGestures(editor)
  const [template, { addTemplatePage }] = await Promise.all([
    templateFor(editor.doc, shown, false).then((t) =>
      inlineTemplatePage(t, n, fetch, missingPictures),
    ),
    import('../../keep/template-page'),
  ])
  if (editor.masterView || !writable()) return false
  const found = editor.doc.pages.findIndex((p) => p.id === asked)
  const at = found < 0 ? editor.pageIndex : found
  endGestures(editor)
  let index = at
  editor.mapDocument((d) => (index = addTemplatePage(d, template, n, at, replaceEmpty).index))
  editor.setPageIndex(index)
  editor.select([])
  toastWithUndo(t('Page added'))
  return true
}

/**
 * Use this layout on the current page (One template page): the current page in template
 * page `n`, keeping its content; one undo step.
 */
export async function layoutFrom(shown: Template, n: number): Promise<boolean> {
  if (editor.masterView || !shown.pages[n]) return false
  const asked = editor.doc.pages[editor.pageIndex]?.id
  endGestures(editor)
  const template = await inlineTemplatePage(shown, n, fetch, missingPictures)
  const at = editor.doc.pages.findIndex((p) => p.id === asked)
  if (at < 0) return false
  endGestures(editor)
  const result = await keepContent(template, at, undefined, n)
  if (!result) return false
  toastWithUndo(appliedMessage(result))
  return true
}

/**
 * A template of this category keeps something of the page at `index`, so the preview can
 * draw the page's own content in it (docs/spec/template-semantics.md, Preview): the page
 * holds content and the template is of the document's kind; never in a video, which takes
 * a template whole.
 */
export function previewsContent(doc: ArtboardDocument, index: number, category: string): boolean {
  const page = doc.pages[index]
  if (!page || !holdsContent(page.elements)) return false
  const kind = resolveKind(doc)
  return kind !== 'video' && kindFamily(docKindFor(category)) === kindFamily(kind)
}

/**
 * Template page `n` with the page at `index`'s own content, at the document's size: what
 * Use this layout on the current page gives (Preview). Null where the template keeps
 * nothing of the page.
 */
export async function previewPage(
  doc: ArtboardDocument,
  index: number,
  template: Template,
  n: number,
): Promise<Page | null> {
  return (await laidOut(doc, index, template, n))?.pages[0] ?? null
}

async function laidOut(doc: ArtboardDocument, index: number, template: Template, n: number) {
  if (!previewsContent(doc, index, template.category)) return null
  const [{ layoutPage }, { keepFitted }] = await Promise.all([
    import('../../keep/template-page'),
    import('../../keep/measure'),
  ])
  return keepFitted((measurer) => layoutPage(doc, template, n, index, measurer))
}

const SUGGESTED = 4
/** pages laid out to find them, each a pass over the fonts */
const TRIED = 8

/**
 * Suggested layouts (docs/spec/editors/design-editing.md): the pages `n` of the template that
 * hold everything on the page at `index`, best first, each drawn with that page's content.
 */
export async function suggestLayouts(
  doc: ArtboardDocument,
  index: number,
  template: Template,
): Promise<{ n: number; page: Page }[]> {
  if (editor.masterView || !previewsContent(doc, index, template.category)) return []
  const { rankLayouts } = await import('../../keep/apply')
  const found: { n: number; page: Page }[] = []
  const holding = rankLayouts(doc, template, index).filter((l) => l.holds)
  for (const { n } of holding.slice(0, TRIED)) {
    const kept = await laidOut(doc, index, template, n)
    if (kept && !kept.added) found.push({ n, page: kept.pages[0]! })
    if (found.length === SUGGESTED) break
  }
  return found
}
