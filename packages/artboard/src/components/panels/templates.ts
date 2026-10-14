// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import type { CanvasElement, Template } from '../../types'
import { editor } from '../../store/editorStore.svelte'
import { t } from '../../i18n'
import { choiceDialog, toast } from '../overlays.svelte'
import { copyPages } from '../../utils/resize'
import { docKindFor } from '../../utils/pages'
import { resolveKind } from '../../export/html/kind'

// ───────────────────────────── apply template

type ApplyMode = 'page' | 'add' | 'design'
/** a deck with content: the template's design on every slide or this one, keeping content */
type DeckMode = 'keep' | 'keep-page' | 'add' | 'design'

function applyTemplate(template: Template, mode: ApplyMode) {
  if (mode === 'design') {
    // undoable, unlike loading a new document
    editor.mapDocument((d) => {
      if (d.name === 'Untitled design') d.name = template.name
      d.width = template.width
      d.height = template.height
      d.pages = copyPages(template)
      // the kind decides the editor the file opens in: a deck stays in Slides, a design
      // (or website, or app) in Design
      const kind = docKindFor(template.category)
      if ((resolveKind(d) === 'deck') === (kind === 'deck')) d.kind = kind
    })
    editor.setPageIndex(0)
    editor.fit()
  } else {
    // template pages with fresh ids (links follow), re-laid-out for the open design's size
    editor.insertPages(
      copyPages(template, editor.doc),
      editor.pageIndex,
      mode === 'page' ? { replaceIndex: editor.pageIndex } : {},
    )
  }
}

/**
 * Keep the deck's content in the template's design (docs/spec/template-semantics.md,
 * Keeping content), every page or one, in one undo step. Pretext and the template's
 * fonts load first, so text is fitted before it is drawn.
 */
async function keepContent(template: Template, only?: number) {
  const keep = await import('../../keep/apply')
  const draft = keep.keepContent(editor.doc, template, { only })
  await keep.loadTextFonts(draft.pages)
  // no canvas to measure with (tests): the canvas's own shrink fits the text
  const measurer = await keep.pretextMeasurer().catch(() => undefined)
  if (editor.masterView || (only !== undefined && !editor.doc.pages[only])) return null
  const result = keep.keepContent(editor.doc, template, { only, measurer })
  editor.mapDocument((d) => {
    if (only === undefined) d.pages = result.pages
    else d.pages[only] = result.pages[0]!
  })
  editor.checkTextFit(result.fit)
  return result
}

/** what applying a template did, for its toast */
function appliedMessage(moved: number, placed: number): string {
  if (moved && placed)
    return t(
      'Template applied. Moved to the notes: {notes}. Pictures or objects kept at their size: {placed}.',
      { notes: moved, placed },
    )
  if (moved) return t('Template applied. Moved to the notes: {count}.', { count: moved })
  if (placed)
    return t('Template applied. Pictures or objects with no frame, kept at their size: {count}.', {
      count: placed,
    })
  return t('Template applied')
}

/** A deck with content: keep it in the template's design, or take the template's pages. */
async function chooseForDeck(template: Template) {
  const { doc } = editor
  const differs = template.width !== doc.width || template.height !== doc.height
  const mode = await choiceDialog<DeckMode>({
    title: t('Use this template'),
    choices: [
      {
        id: 'keep',
        label: t('Apply to every slide'),
        primary: true,
        hint: t('Keeps your content'),
      },
      { id: 'keep-page', label: t('Apply to this slide'), hint: t('Keeps your content') },
      {
        id: 'add',
        label: t('Add as new pages'),
        hint: differs ? t('Laid out to fit your current size') : undefined,
      },
      {
        id: 'design',
        label: t('Use the template’s sample content'),
        hint: differs
          ? t('Changes the size to {width} × {height} px', {
              width: template.width,
              height: template.height,
            })
          : t('Replaces every slide'),
      },
    ],
  })
  if (!mode || editor.masterView) return
  if (mode === 'add' || mode === 'design') {
    applyTemplate(template, mode)
    toast(t('Template applied'), { action: { label: t('Undo'), onClick: () => editor.undo() } })
    return
  }
  const result = await keepContent(template, mode === 'keep-page' ? editor.pageIndex : undefined)
  if (!result) return
  toast(appliedMessage(result.moved, result.placed), {
    action: { label: t('Undo'), onClick: () => editor.undo() },
    ...(result.moved || result.placed ? { duration: 8000 } : {}),
  })
}

/** the elements hold something of the user's: more than empty placeholders and master shapes */
function holdsContent(els: CanvasElement[]): boolean {
  return els.some((e) => {
    if (e.master) return false
    if (e.type === 'text') return e.text.trim().length > 0
    if (e.type === 'image') return !!e.src
    return e.type !== 'group' || holdsContent(e.children)
  })
}

/** Ask how to use the template when the design already has content. */
export async function chooseAndApply(template: Template) {
  if (editor.masterView) return
  const { doc } = editor
  if (!doc.pages.some((p) => p.elements.length > 0)) {
    applyTemplate(template, 'design')
    return
  }
  if (resolveKind(doc) === 'deck' && docKindFor(template.category) === 'deck') {
    // a deck of empty placeholders has nothing to keep: it takes the template whole
    if (doc.pages.some((p) => holdsContent(p.elements))) await chooseForDeck(template)
    else applyTemplate(template, 'design')
    return
  }
  const n = template.pages.length
  const differs = template.width !== doc.width || template.height !== doc.height
  const fitted = differs ? t('Laid out to fit your current size') : undefined
  const mode = await choiceDialog<ApplyMode>({
    title: t('Use this template'),
    message: n > 1 ? t('This template has {count} pages.', { count: n }) : undefined,
    choices: [
      { id: 'page', label: t('Replace the current page'), primary: true, hint: fitted },
      { id: 'add', label: t('Add as new pages'), hint: fitted },
      {
        id: 'design',
        label: t('Replace the whole design'),
        hint: differs
          ? t('Changes the size to {width} × {height} px', {
              width: template.width,
              height: template.height,
            })
          : undefined,
      },
    ],
  })
  if (!mode || editor.masterView) return
  applyTemplate(template, mode)
  toast(t('Template applied'), { action: { label: t('Undo'), onClick: () => editor.undo() } })
}
