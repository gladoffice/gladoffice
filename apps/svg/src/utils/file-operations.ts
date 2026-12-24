// SPDX-License-Identifier: Apache-2.0
import type { EditorContext } from '@gladoffice/platform'
import { openContentPreview } from '@gladoffice/ui/content-preview'
import { msg } from '../i18n'
import { readSvgFileInSlices, serializeSvgFile } from '../io/svg-file'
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
 * File › Import Lottie…: the animation (of a `.lottie` file, its first) opens as a new SVG
 * document in its own tab; a host that cannot open one gets it in this tab's drawing,
 * undoably.
 */
export async function importLottieDocument(editor: Editor): Promise<void> {
  try {
    const picked = await editor.host.pickFile(['.json', '.lottie'])
    if (!picked) return
    const { importLottieBytes } = await import('../io/lottie-file')
    const { json, ...result } = await importLottieBytes(picked.bytes)
    // the original as lottie-web plays it, expressions included, on the content origin
    // (docs/spec/svg-editor.md, Import safety)
    const previewOriginal = {
      label: editor.t('io.lottie.previewOriginal'),
      onClick: () =>
        void openContentPreview({
          page: 'lottie',
          title: editor.t('io.lottie.previewOriginal'),
          closeLabel: editor.t('preview.close'),
          message: { animation: json },
        }),
    }
    const notices = result.warningMessages.length
      ? result.warningMessages.map(editor.translateMessage).join('\n')
      : editor.t('io.lottie.imported')
    const stem = picked.name.replace(/\.(json|lottie)$/i, '') || editor.t('io.importedLottieName')
    const project =
      result.project.name === 'Imported Lottie' ? { ...result.project, name: stem } : result.project
    if (editor.host.openNew) {
      editor.host.openNew({
        name: `${stem}.svg`,
        bytes: new TextEncoder().encode(serializeSvgFile(project)),
        mimeType: 'image/svg+xml',
      })
      editor.showToast(notices, 'info', previewOriginal)
      return
    }
    editor.document.execute(ReplaceProjectCommand(project))
    resetView(editor, 'animate')
    editor.showToast(notices, 'info', previewOriginal)
  } catch (error) {
    const deep = error instanceof NestedTooDeepError
    editor.showToast(deep ? TOO_DEEP : msg('toast.importLottieFailed'), 'error')
  }
}
