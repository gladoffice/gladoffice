// SPDX-License-Identifier: Apache-2.0
import type { EditorContext } from '@gladoffice/platform'
import { openContentPreview } from '@gladoffice/ui/content-preview'
import { msg } from '../i18n'
import { readSvgFile, serializeSvgFile } from '../io/svg-file'
import type { Project } from '../model/types'
import { freshOutlines } from '../shapes/fresh-outlines'
import { loadShapeKit } from '../shapes/lazy.svelte'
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

/**
 * Loads the tab's file: saved by this editor, it opens as it was; any other SVG is imported.
 * When its markup differs from the editor's model, the model opens and a notice offers the
 * markup instead, as one undoable step (docs/spec/svg-editor.md, When the markup and the
 * model disagree). A shape outline an early build left stale is drawn again before the
 * drawing joins the document, so it is never edited or saved stale; without the gallery
 * (offline) the open fails (svg-editor.md, Basic shapes).
 */
export async function openSvgText(
  editor: Editor,
  text: string,
  fileName: string,
  context: Pick<EditorContext, 'onSaveAsFirst' | 'onImportReport' | 'onNewerFormat'>,
): Promise<void> {
  const opened = readSvgFile(text, fileName)
  let project = opened.project
  if (opened.staleShapes) {
    try {
      project = await freshOutlines(project, opened.staleShapes, loadShapeKit)
    } catch {
      throw new Error(editor.t('toast.openFailed'))
    }
  }
  editor.document.replaceProject(project, true)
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
function ReplaceProjectCommand(project: Project, label = 'Import Lottie'): Command {
  return {
    label,
    apply: () => project,
    invert: (preApplyProject) => preApplyProject,
  }
}

/** A ZIP begins with "PK": a dotLottie file rather than Lottie JSON. */
function isZip(bytes: Uint8Array): boolean {
  return bytes[0] === 0x50 && bytes[1] === 0x4b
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
    // the Lottie importer (and the dotLottie reader) load on first use
    const { importLottie } = await import('../io/lottie-import')
    const json = isZip(picked.bytes)
      ? (await import('../dotlottie')).dotLottieAnimation(picked.bytes)
      : (JSON.parse(new TextDecoder().decode(picked.bytes)) as Record<string, unknown>)
    // merge paths combine shapes with the boolean ops, loaded only for a file that has them
    const clipper = /"ty"\s*:\s*"mm"/.test(JSON.stringify(json))
      ? await (await import('../agent/boolean')).loadClipper()
      : undefined
    const result = importLottie(json, { clipper })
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
  } catch {
    editor.showToast(msg('toast.importLottieFailed'), 'error')
  }
}
