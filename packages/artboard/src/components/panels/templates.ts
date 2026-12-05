// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.
// Modified by GladOffice.
import type { ArtboardDocument, Page, Template, TemplateMeta } from '../../types'
import { editor } from '../../store/editorStore.svelte'
import { locale, t } from '../../i18n'
import { inlineTemplateImages } from '../../utils/inlineImages'
import type { TemplateLibrary } from '../config'
import { choiceDialog, errorToast, missingPictures, toast } from '../overlays.svelte'
import { fetchTemplate, templateLang } from '../../gallery/templateCache'
import {
  defaultTemplateLanguage,
  templateLanguageName,
  templateLanguages,
} from '../../gallery/templateLangs'
import { copyPages } from '../../utils/resize'
import { resolveKind } from '../../export/html/kind'
import { holdsContent, keepInTemplate, keepsContent, takeTemplate } from '../../utils/take-template'
import { docKindFor, kindFamily } from '../../utils/pages'
import { docFromTemplate } from '../../utils/factory'
import { templateApplied, templateMusicFor } from '../../utils/template-sound'
import { videoTemplateTaken } from '../template-taken'

// ───────────────────────────── apply template

type ApplyMode = 'page' | 'add' | 'design'
/** a document with content: the template's design on every page or this one, keeping content */
type KeepMode = 'keep' | 'keep-page'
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

/** the "New file" choice, below the one that replaces the whole document; none without a host */
const newFileChoice = (openNew?: OpenNew) =>
  openNew ? [{ id: 'new' as const, label: t('New file') }] : []

function applyTemplate(template: Template, mode: ApplyMode) {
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
    editor.insertPages(copyPages(template, editor.doc), editor.pageIndex, mode === 'page')
  }
}

/**
 * Keep the document's content in the template's design (docs/spec/template-semantics.md,
 * Keeping content), every page or one, in one undo step. Pretext and the template's
 * fonts load first, so text is fitted before it is drawn. Outside a deck, text with no
 * slot goes to new pages (there are no notes to see). Every page takes the template's
 * style as the agent's apply_template does (keepInTemplate, The template's style).
 */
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

async function keepContent(template: Template, only?: number, openNew?: OpenNew) {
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
  if (!writable()) {
    await refusedHere(template, openNew)
    return null
  }
  const before = editor.doc
  editor.mapDocument((d) => {
    if (only === undefined) keepInTemplate(d, result.pages, template.id)
    else d.pages.splice(only, 1, ...result.pages)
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
  editor.stopTextEdit()
  editor.stopCrop()
  editor.stopEditPoints()
  const template = await inlineTemplateImages(
    await library.load(id, locale.current),
    fetch,
    missingPictures,
  )
  return !!(await keepContent(template))
}

/** what applying a template did, for its toast */
function appliedMessage(moved: number, placed: number, added: number): string {
  if (added && placed)
    return t(
      'Template applied. Text with no place in it is on new pages: {pages}. Images or objects kept at their size: {placed}.',
      { pages: added, placed },
    )
  if (added)
    return t('Template applied. Text with no place in it is on new pages: {count}.', {
      count: added,
    })
  if (moved && placed)
    return t(
      'Template applied. Moved to the notes: {notes}. Images or objects kept at their size: {placed}.',
      { notes: moved, placed },
    )
  if (moved) return t('Template applied. Moved to the notes: {count}.', { count: moved })
  if (placed)
    return t('Template applied. Images or objects with no frame, kept at their size: {count}.', {
      count: placed,
    })
  return t('Template applied')
}

/**
 * The template's languages, for the choices that bring its text in (template-semantics.md,
 * The template's language).
 */
export interface TemplateLanguages {
  meta: Pick<TemplateMeta, 'lang' | 'tr'>
  /**
   * the language of `templateLanguages(meta)` the given template was loaded in, where the
   * list starts; by default `defaultTemplateLanguage`, as a tile shows it
   */
  lang?: string
  /** the template in a language of `templateLanguages(meta)`, its pictures inlined */
  load: (code: string) => Promise<Template>
}

/**
 * The Language list that goes with the choices bringing the template's text in, drawn
 * above `before`, and what the dialog's choice brings in: the template in the language
 * chosen (loaded on demand), or the one given.
 */
function languagePicker(
  template: Template,
  languages: TemplateLanguages | undefined,
  before: string,
) {
  const offered = languages ? templateLanguages(languages.meta) : []
  const start = languages
    ? (languages.lang ?? defaultTemplateLanguage(languages.meta, locale.current))
    : ''
  let chosen = start
  const options = offered
    .filter((l) => l.code !== 'und' || offered.length > 1)
    .map(({ code, original }) => {
      const name = templateLanguageName(code, offered, locale.current)
      return {
        value: code,
        label:
          original && offered.length > 1 ? t('{language} (original)', { language: name }) : name,
      }
    })
  const picker = options.length
    ? {
        label: t('Language'),
        options,
        value: chosen,
        before,
        onChange: (value: string) => (chosen = value),
      }
    : undefined
  /** the template the choice brings in; null when it could not be loaded */
  const inChosen = async (): Promise<Template | null> => {
    if (!languages || templateLang(languages.meta, chosen) === templateLang(languages.meta, start))
      return template
    try {
      return await languages.load(chosen)
    } catch (error) {
      errorToast(t('Could not load template'), error)
      return null
    }
  }
  return { picker, inChosen }
}

/** A deck with content: keep it in the template's design, or take the template's pages. */
async function chooseForDeck(template: Template, languages?: TemplateLanguages, openNew?: OpenNew) {
  const { doc } = editor
  const differs = template.width !== doc.width || template.height !== doc.height
  const { picker, inChosen } = languagePicker(template, languages, 'add')
  const mode = await choiceDialog<KeepMode | 'add' | 'design' | 'new'>({
    title: t('Use this template'),
    picker,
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
        danger: true,
        hint: differs
          ? t('Changes the size to {width} × {height} px', {
              width: template.width,
              height: template.height,
            })
          : t('Replaces every slide'),
      },
      ...newFileChoice(openNew),
    ],
  })
  await applyMode(template, mode, inChosen, openNew)
}

/** Apply in the chosen way: keeping the content, or with the template's sample content. */
async function applyMode(
  template: Template,
  mode: KeepMode | ApplyMode | 'new' | null,
  inChosen: () => Promise<Template | null>,
  openNew?: OpenNew,
) {
  if (!mode || editor.masterView) return
  if (mode !== 'keep' && mode !== 'keep-page') {
    // the template's text comes in: in the language chosen
    const chosen = await inChosen()
    if (!chosen) return
    if (mode === 'new') {
      if (openNew) await openAsNew(chosen, openNew)
      return
    }
    if (editor.masterView) return
    // the file taken by another window while the language loaded: never applied here
    if (!writable()) return refusedHere(chosen, openNew)
    applyTemplate(chosen, mode)
    toast(t('Template applied'), { action: { label: t('Undo'), onClick: () => editor.undo() } })
    return
  }
  const result = await keepContent(
    template,
    mode === 'keep-page' ? editor.pageIndex : undefined,
    openNew,
  )
  if (!result) return
  toast(appliedMessage(result.moved, result.placed, result.added), {
    action: { label: t('Undo'), onClick: () => editor.undo() },
    ...(result.moved || result.placed ? { duration: 8000 } : {}),
  })
}

/**
 * A template of one of these categories would keep something of this page, so its tile
 * could draw the page's own content (docs/spec/template-semantics.md, Preview): the page
 * holds content and the template is of the document's kind; never in a video, which takes
 * a template whole.
 */
export function previewsContent(
  doc: ArtboardDocument,
  index: number,
  categories: readonly string[],
): boolean {
  const page = doc.pages[index]
  if (!page || !holdsContent(page.elements)) return false
  const kind = resolveKind(doc)
  if (kind === 'video') return false
  return categories.some((category) => kindFamily(docKindFor(category)) === kindFamily(kind))
}

/**
 * What a template's tile draws, switched to the user's content, where applying it would
 * keep content (docs/spec/template-semantics.md, Preview): the page's own content in the
 * template's design, at the document's size. Null elsewhere, and for a page with nothing
 * on it.
 */
export async function previewPage(
  doc: ArtboardDocument,
  index: number,
  template: Template,
): Promise<Page | null> {
  if (!previewsContent(doc, index, [template.category])) return null
  const { keepContent } = await import('../../keep/apply')
  const spill = resolveKind(doc) !== 'deck'
  return keepContent(doc, template, { only: index, spill }).pages[0] ?? null
}

/**
 * Use a template of the host's library here. The Templates panel's tiles and the template
 * library the panel opens (docs/spec/libraries.md, 5) both come this way, so both ask the
 * same (owner decision, 2026-11-21): the template in `lang` (a code of its Language list:
 * the library preview's choice, else where the list starts), its pictures inlined, then
 * `chooseAndApply` with its languages. `loaded` is the template in `lang` when the caller
 * has it (a tile's own template).
 */
export async function useLibraryTemplate(
  meta: TemplateMeta,
  load: (id: string, lang?: string) => Promise<Template>,
  openNew?: OpenNew,
  lang = defaultTemplateLanguage(meta, locale.current),
  loaded?: Template | null,
) {
  if (editor.masterView) return
  let use: (() => Promise<void>) | null
  try {
    use = await prepareLibraryTemplate(meta, load, openNew, lang, loaded)
  } catch (error) {
    errorToast(t('Could not load template'), error)
    return
  }
  await use()
}

/**
 * `useLibraryTemplate`'s slow part, changing nothing: the template in `lang` with its
 * pictures inlined; then the call that asks how to use it (`chooseAndApply`). Throws when
 * the template cannot be loaded.
 */
export async function prepareLibraryTemplate(
  meta: TemplateMeta,
  load: (id: string, lang?: string) => Promise<Template>,
  openNew?: OpenNew,
  lang = defaultTemplateLanguage(meta, locale.current),
  loaded?: Template | null,
): Promise<() => Promise<void>> {
  const inLanguage = (code: string) => fetchTemplate(meta.id, templateLang(meta, code), load)
  const template = await inlineTemplateImages(
    loaded ?? (await inLanguage(lang)),
    fetch,
    missingPictures,
  )
  return () =>
    chooseAndApply(
      template,
      {
        meta,
        lang,
        // another of the template's languages, chosen in the dialog
        load: async (code) => inlineTemplateImages(await inLanguage(code), fetch, missingPictures),
      },
      openNew,
    )
}

/**
 * Ask how to use the template when the design already has content. `languages` adds the
 * template's Language list to the choices that bring its text in; `openNew` adds "New
 * file", which opens the template in a new tab.
 */
export async function chooseAndApply(
  template: Template,
  languages?: TemplateLanguages,
  openNew?: OpenNew,
) {
  if (editor.masterView) return
  const { doc } = editor
  if (!doc.pages.some((p) => p.elements.length > 0)) {
    applyTemplate(template, 'design')
    return
  }
  const keep = keepsContent(doc, template.category)
  if (resolveKind(doc) === 'deck' && template.category === 'presentation') {
    // a deck of empty placeholders has nothing to keep: it takes the template whole
    if (keep) await chooseForDeck(template, languages, openNew)
    else applyTemplate(template, 'design')
    return
  }
  const n = template.pages.length
  const differs = template.width !== doc.width || template.height !== doc.height
  const fitted = differs ? t('Laid out to fit your current size') : undefined
  const pages = doc.pages.length > 1
  // a video takes a template whole or opens it as a new file (docs/spec/video.md, 1)
  const video = resolveKind(doc) === 'video'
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
  const partial = video
    ? []
    : [
        { id: 'page' as const, label: t('Replace the current page'), primary: !keep, hint: fitted },
        { id: 'add' as const, label: t('Add as new pages'), hint: fitted },
      ]
  const { picker, inChosen } = languagePicker(template, languages, video ? 'design' : 'page')
  const mode = await choiceDialog<KeepMode | ApplyMode | 'new'>({
    title: t('Use this template'),
    message: n > 1 ? t('This template has {count} pages.', { count: n }) : undefined,
    picker,
    // a video's: Language, the replace choice in red (not the default), New file
    stacked: video,
    choices: [
      ...keeping,
      ...partial,
      {
        id: 'design',
        label: t('Replace the whole design'),
        danger: true,
        hint: differs
          ? t('Changes the size to {width} × {height} px', {
              width: template.width,
              height: template.height,
            })
          : undefined,
      },
      ...newFileChoice(openNew),
    ],
  })
  await applyMode(template, mode, inChosen, openNew)
}
