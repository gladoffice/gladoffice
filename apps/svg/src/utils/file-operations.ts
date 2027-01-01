// SPDX-License-Identifier: Apache-2.0
import type { EditorContext } from '@gladoffice/platform'
import { openContentPreview } from '@gladoffice/ui/content-preview'
import { msg } from '../i18n'
import type { EnglishKey } from '../i18n/en'
import { readSvgFileInSlices, serializeSvgFile } from '../io/svg-file'
import type { ImportedVector } from '../io/vector-file'
import { NestedTooDeepError, TOO_DEEP } from '../model/levels'
import type { Project } from '../model/types'
import type { Command } from '../store/commands'
import type { Editor, EditorMode } from '../store/editor.svelte'
import { defaultModeForProject, enterMode } from '../store/mode'

/** The view a newly shown document starts from: nothing selected, playhead at zero. */
function resetView(editor: Editor, mode: EditorMode): void {
  editor.selection.clear()
  editor.timeline.clearKeyframes()
  editor.playback.pause()
  editor.playback.seek(0)
  enterMode(editor, mode)
  // another drawing in an open canvas (the markup instead, a Lottie import) comes up fitted
  editor.viewport.fit()
}

/**
 * Loads the tab's file: saved by this editor, it opens as it was; any other SVG is imported.
 * When its markup differs from the editor's model, the model opens and a notice offers the
 * markup instead, as one undoable step (docs/spec/svg-editor.md, When the markup and the
 * model disagree). The editor has no part of the drawing until all of it is read.
 */
export async function openSvgText(
  editor: Editor,
  text: string,
  fileName: string,
  context: Pick<EditorContext, 'onSaveAsFirst' | 'onImportReport' | 'onNewerFormat' | 'closed'>,
): Promise<void> {
  const opened = await readSvgFileInSlices(text, fileName, context.closed).catch((error) => {
    if (!(error instanceof NestedTooDeepError)) throw error
    throw new Error(editor.translateMessage(TOO_DEEP))
  })
  editor.document.replaceProject(opened.project, true)
  resetView(editor, opened.fromMetadata ? defaultModeForProject(opened.project) : 'design')
  // a newer GladOffice's drawing is never saved over (svg-editor.md, Model version)
  if (opened.newer) {
    context.onSaveAsFirst?.()
    context.onImportReport?.({ compat: [], items: [], newer: opened.newer })
  }
  if (opened.newerFormat) {
    context.onSaveAsFirst?.()
    context.onNewerFormat?.(opened.newerFormat)
  }
  editor.showToasts(opened.warnings)
  if (!opened.markupDiffers) return
  editor.showToast(msg('io.svg.markupDiffers'), 'info', {
    label: editor.t('io.svg.openMarkup'),
    onClick: () => {
      const markup = opened.importMarkup()
      editor.document.execute(ReplaceProjectCommand(markup.project, 'Open the markup'))
      resetView(editor, 'design')
      editor.showToasts(markup.warnings)
    },
  })
}

/** A whole new project as one undoable edit, so the tab stays dirty until it is saved. */
export function ReplaceProjectCommand(project: Project, label = 'Import Lottie'): Command {
  return {
    label,
    apply: () => project,
    invert: (preApplyProject) => preApplyProject,
  }
}

/**
 * Plays what runs a file's own scripts in the preview dialog, once the unsaved work is kept: a
 * script that never returns hangs the app in some browsers (svg-editor.md, Import safety). The
 * shell says why it does not play.
 */
export async function previewContent(
  editor: Editor,
  page: 'svg-run' | 'lottie',
  title: string,
  message: Record<string, unknown>,
): Promise<void> {
  if ((await editor.host.keepWork?.()) === false) return
  await openContentPreview({ page, title, closeLabel: editor.t('preview.close'), message })
}

/**
 * File › Import Lottie…: the animation (of a `.lottie` file, its first), or a DragonBones
 * skeleton, opens as a new SVG document in its own tab; a host that cannot open one gets it in this tab's drawing,
 * undoably.
 */
export async function importLottieDocument(editor: Editor): Promise<void> {
  try {
    const picked = await editor.host.pickFile(['.json', '.lottie', '.zip'])
    if (!picked) return
    const { importLottieBytes } = await import('../io/lottie-file')
    const { json, ...result } = await importLottieBytes(picked.bytes)
    // the original as lottie-web plays it, expressions included, on the content origin
    // (docs/spec/svg-editor.md, Import safety)
    const previewOriginal = json && {
      label: editor.t('io.lottie.previewOriginal'),
      onClick: () =>
        void previewContent(editor, 'lottie', editor.t('io.lottie.previewOriginal'), {
          animation: json,
        }),
    }
    const notices = result.warningMessages.length
      ? result.warningMessages.map(editor.translateMessage).join('\n')
      : editor.t(json ? 'io.lottie.imported' : 'io.dragonbones.imported')
    const stem =
      picked.name.replace(/\.(json|lottie|zip)$/i, '') || editor.t('io.importedLottieName')
    const project =
      result.project.name === 'Imported Lottie' ? { ...result.project, name: stem } : result.project
    if (editor.host.openNew) {
      editor.host.openNew({
        name: `${stem}.svg`,
        bytes: new TextEncoder().encode(serializeSvgFile(project)),
        mimeType: 'image/svg+xml',
      })
      editor.showToast(notices, 'info', previewOriginal ?? undefined)
      return
    }
    editor.document.execute(ReplaceProjectCommand(project))
    resetView(editor, 'animate')
    editor.showToast(notices, 'info', previewOriginal ?? undefined)
  } catch (error) {
    const deep = error instanceof NestedTooDeepError
    editor.showToast(deep ? TOO_DEEP : msg('toast.importLottieFailed'), 'error')
  }
}

/**
 * File › Import Illustrator or PDF…: each page (Illustrator: artboard) opens as a drawing in
 * its own tab, the first ten of a longer file; a host that cannot open one gets the first
 * page in place of this tab's drawing, undoably (svg-editor.md, Import of .ai and PDF).
 */
export async function importVectorDocument(editor: Editor): Promise<void> {
  let picked: { name: string; bytes: Uint8Array } | null
  try {
    picked = await editor.host.pickFile(['.ai', '.pdf'])
  } catch {
    editor.showToast(msg('io.vector.importFailed'), 'error')
    return
  }
  if (!picked) return
  const imported = await vectorPages(editor, picked.bytes, picked.name, !editor.host.openNew)
  if (typeof imported === 'string') return
  if (editor.host.openNew) openEach(editor, imported.drawings)
  else if (imported.first) replaceWith(editor, imported.first)
  showNotes(editor, imported, picked.name)
}

/**
 * An `.ai` the shell opened in this tab (svg-editor.md, Import of .ai and PDF): its first
 * page becomes this tab's drawing, undoably, the others open in tabs of their own. `closed`
 * stops it when the tab closes; what the user drew while it ran stays, and every page then
 * opens in a tab of its own. Null when it was imported, else why not.
 */
export async function openVectorFile(
  editor: Editor,
  bytes: Uint8Array,
  name: string,
  closed?: AbortSignal,
): Promise<EnglishKey | null> {
  const { count } = editor.document.edits
  // a copy: the worker takes its bytes, and the shell keeps the file it opened
  const imported = await vectorPages(editor, bytes.slice(), name, true, closed)
  if (typeof imported === 'string') return imported
  const drawnMeanwhile = editor.document.edits.count !== count
  if (drawnMeanwhile && editor.host.openNew) openEach(editor, imported.drawings)
  else {
    if (imported.first) replaceWith(editor, imported.first)
    if (editor.host.openNew) openEach(editor, imported.drawings.slice(1))
  }
  showNotes(editor, imported, name)
  return null
}

// a large file takes a while: the Cancel stays until the import ends (its answer replaces it)
const IMPORTING_TOAST_MS = 10 * 60_000

/**
 * The import, off the page with a Cancel, its first drawing read for this tab when
 * `forThisTab`; why not when it was cancelled or cannot be read (said).
 */
async function vectorPages(
  editor: Editor,
  bytes: Uint8Array,
  name: string,
  forThisTab: boolean,
  closed?: AbortSignal,
): Promise<(ImportedVector & { first?: Project }) | EnglishKey> {
  const controller = new AbortController()
  closed?.addEventListener('abort', () => controller.abort(), { once: true })
  editor.showToast(
    msg('io.vector.importing', { name }),
    'info',
    { label: editor.t('export.cancel'), onClick: () => controller.abort() },
    IMPORTING_TOAST_MS,
  )
  try {
    const { runVectorImport } = await import('../io/vector-run')
    const imported = await runVectorImport({ bytes, name }, controller.signal)
    if (controller.signal.aborted) return 'io.vector.importFailed'
    if ('error' in imported) {
      editor.showToast(msg(imported.error), 'error')
      return imported.error
    }
    const [drawing] = imported.drawings
    if (!forThisTab || !drawing) return imported
    const read = await readSvgFileInSlices(drawing.svg, drawing.name, controller.signal)
    return { ...imported, first: read.project }
  } catch {
    if (!controller.signal.aborted) editor.showToast(msg('io.vector.importFailed'), 'error')
    return 'io.vector.importFailed'
  }
}

function openEach(editor: Editor, drawings: ImportedVector['drawings']): void {
  for (const drawing of drawings)
    editor.host.openNew!({
      name: drawing.name,
      bytes: new TextEncoder().encode(drawing.svg),
      mimeType: 'image/svg+xml',
    })
}

function replaceWith(editor: Editor, project: Project): void {
  editor.document.execute(ReplaceProjectCommand(project, 'Import Illustrator or PDF'))
  resetView(editor, 'design')
}

/** what was left out, or that it is done: either replaces the Cancel toast */
function showNotes(editor: Editor, imported: ImportedVector, name: string): void {
  const notes = imported.notes.map((note) => msg(note.key, note.vars))
  editor.showToasts(notes.length ? notes : [msg('io.vector.imported', { name })])
}
