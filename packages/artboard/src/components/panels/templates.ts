// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import type { ArtboardDocument, Page, Template } from '../../types'
import { editor } from '../../store/editorStore.svelte'
import { locale, t } from '../../i18n'
import { inlineTemplateImages } from '../../utils/inlineImages'
import type { TemplateLibrary } from '../config'
import { choiceDialog, toast } from '../overlays.svelte'
import { copyPages } from '../../utils/resize'
import { resolveKind } from '../../export/html/kind'
import { holdsContent, keepsContent, takeTemplate } from '../../utils/take-template'

// ───────────────────────────── apply template

type ApplyMode = 'page' | 'add' | 'design'
/** a document with content: the template's design on every page or this one, keeping content */
type KeepMode = 'keep' | 'keep-page'

function applyTemplate(template: Template, mode: ApplyMode) {
  if (mode === 'design') {
    // undoable, unlike loading a new document
    editor.mapDocument((d) => takeTemplate(d, template, editor.untitledName))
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
 * Keep the document's content in the template's design (docs/spec/template-semantics.md,
 * Keeping content), every page or one, in one undo step. Pretext and the template's
 * fonts load first, so text is fitted before it is drawn. Outside a deck, text with no
 * slot goes to new pages (there are no notes to see). `also` changes the document in the
 * same commit.
 */
async function keepContent(
  template: Template,
  only?: number,
  also?: (d: ArtboardDocument) => void,
) {
  const [keep, { keepFitted }] = await Promise.all([
    import('../../keep/apply'),
    import('../../keep/measure'),
  ])
  const spill = resolveKind(editor.doc) !== 'deck'
  const result = await keepFitted((measurer) =>
    editor.masterView || (only !== undefined && !editor.doc.pages[only])
      ? null
      : keep.keepContent(editor.doc, template, {
          only,
          spill,
          ...(measurer ? { measurer } : {}),
        }),
  )
  if (!result) return null
  editor.mapDocument((d) => {
    if (only === undefined) {
      d.pages = result.pages
      // the design is the template's on every page now
      d.template = template.id
    } else d.pages.splice(only, 1, ...result.pages)
    also?.(d)
  })
  editor.checkTextFit(result.fit)
  return result
}

/**
 * "As designed" in the style picker (docs/spec/editors.md, Style panel and picker): the
 * engine cannot take a style off, so the template the document was made from is applied
 * again keeping the content, and the style goes in the same undo step. False when there
 * is nothing to go back to (no style, no source template, Slide Master view).
 */
export async function restoreDesign(library: TemplateLibrary | undefined): Promise<boolean> {
  const id = editor.doc.template
  if (!id || !library || !editor.doc.style || editor.masterView) return false
  editor.stopTextEdit()
  editor.stopCrop()
  editor.stopEditPoints()
  const template = await inlineTemplateImages(await library.load(id, locale.current))
  const deck = resolveKind(editor.doc) === 'deck'
  const result = await keepContent(template, undefined, (d) => {
    delete d.style
    // the style wrote the deck's theme; a template carries none
    if (deck) delete d.theme
  })
  return !!result
}

/** what applying a template did, for its toast */
function appliedMessage(moved: number, placed: number, added: number): string {
  if (added && placed)
    return t(
      'Template applied. Text with no place in it is on new pages: {pages}. Pictures or objects kept at their size: {placed}.',
      { pages: added, placed },
    )
  if (added)
    return t('Template applied. Text with no place in it is on new pages: {count}.', {
      count: added,
    })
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
  const mode = await choiceDialog<KeepMode | 'add' | 'design'>({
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
  await applyMode(template, mode)
}

/** Apply in the chosen way: keeping the content, or with the template's sample content. */
async function applyMode(template: Template, mode: KeepMode | ApplyMode | null) {
  if (!mode || editor.masterView) return
  if (mode !== 'keep' && mode !== 'keep-page') {
    applyTemplate(template, mode)
    toast(t('Template applied'), { action: { label: t('Undo'), onClick: () => editor.undo() } })
    return
  }
  const result = await keepContent(template, mode === 'keep-page' ? editor.pageIndex : undefined)
  if (!result) return
  toast(appliedMessage(result.moved, result.placed, result.added), {
    action: { label: t('Undo'), onClick: () => editor.undo() },
    ...(result.moved || result.placed ? { duration: 8000 } : {}),
  })
}

/**
 * What a template's tile draws where applying it would keep content
 * (docs/spec/template-semantics.md, Preview): the page's own content in the template's
 * design, at the document's size. Null elsewhere, and for a page with nothing on it.
 */
export async function previewPage(
  doc: ArtboardDocument,
  index: number,
  template: Template,
): Promise<Page | null> {
  const page = doc.pages[index]
  if (!page || !holdsContent(page.elements) || !keepsContent(doc, template.category)) return null
  const { keepContent } = await import('../../keep/apply')
  const spill = resolveKind(doc) !== 'deck'
  return keepContent(doc, template, { only: index, spill }).pages[0] ?? null
}

/** Ask how to use the template when the design already has content. */
export async function chooseAndApply(template: Template) {
  if (editor.masterView) return
  const { doc } = editor
  if (!doc.pages.some((p) => p.elements.length > 0)) {
    applyTemplate(template, 'design')
    return
  }
  const keep = keepsContent(doc, template.category)
  if (resolveKind(doc) === 'deck' && template.category === 'presentation') {
    // a deck of empty placeholders has nothing to keep: it takes the template whole
    if (keep) await chooseForDeck(template)
    else applyTemplate(template, 'design')
    return
  }
  const n = template.pages.length
  const differs = template.width !== doc.width || template.height !== doc.height
  const fitted = differs ? t('Laid out to fit your current size') : undefined
  const pages = doc.pages.length > 1
  // a design, website or app with a template of its kind keeps its content
  const keeping = keep
    ? [
        ...(pages
          ? [
              {
                id: 'keep' as const,
                label: t('Apply to every page'),
                primary: true,
                hint: t('Keeps your content'),
              },
            ]
          : []),
        {
          id: 'keep-page' as const,
          label: t('Apply to this page'),
          primary: !pages,
          hint: t('Keeps your content'),
        },
      ]
    : []
  const mode = await choiceDialog<KeepMode | ApplyMode>({
    title: t('Use this template'),
    message: n > 1 ? t('This template has {count} pages.', { count: n }) : undefined,
    choices: [
      ...keeping,
      { id: 'page', label: t('Replace the current page'), primary: !keep, hint: fitted },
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
  await applyMode(template, mode)
}
