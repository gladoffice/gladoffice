// SPDX-License-Identifier: Apache-2.0
import { msg } from '../i18n'
import { readSvgFile, serializeSvgFile } from '../io/svg-file'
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
}

/** Loads the tab's file: saved by this editor, it opens as it was; any other SVG is imported. */
export function openSvgText(editor: Editor, text: string, fileName: string): void {
  const opened = readSvgFile(text, fileName)
  editor.document.replaceProject(opened.project, true)
  resetView(editor, opened.fromMetadata ? defaultModeForProject(opened.project) : 'design')
  editor.showToasts(opened.warnings, 'warning')
}

/** A whole new project as one undoable edit, so the tab stays dirty until it is saved. */
function ReplaceProjectCommand(project: Project): Command {
  return {
    label: 'Import Lottie',
    apply: () => project,
    invert: (preApplyProject) => preApplyProject,
  }
}

/**
 * File › Import Lottie…: the animation opens as a new SVG document in its own tab;
 * a host that cannot open one gets it in this tab's drawing, undoably.
 */
export async function importLottieDocument(editor: Editor): Promise<void> {
  try {
    const picked = await editor.host.pickFile(['.json'])
    if (!picked) return
    // the Lottie importer loads on first use
    const { importLottie } = await import('../io/lottie-import')
    const result = importLottie(
      JSON.parse(new TextDecoder().decode(picked.bytes)) as Record<string, unknown>,
    )
    const stem = picked.name.replace(/\.json$/i, '') || editor.t('io.importedLottieName')
    const project =
      result.project.name === 'Imported Lottie' ? { ...result.project, name: stem } : result.project
    if (editor.host.openNew) {
      editor.host.openNew({
        name: `${stem}.svg`,
        bytes: new TextEncoder().encode(serializeSvgFile(project)),
        mimeType: 'image/svg+xml',
      })
      editor.showToasts(result.warningMessages, 'warning')
      return
    }
    editor.document.execute(ReplaceProjectCommand(project))
    resetView(editor, 'animate')
    editor.showToasts(result.warningMessages, 'warning')
  } catch {
    editor.showToast(msg('toast.importLottieFailed'), 'error')
  }
}
