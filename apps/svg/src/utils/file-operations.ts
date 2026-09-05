import { msg, t } from '../i18n'
import type { TranslationMessage } from '../i18n'
import { createBlankProject } from '../model/factories'
import type { Project } from '../model/types'
import { createIntroSample } from '../samples/intro'
import { deserializeProject, serializeProject } from '../io/project-file'
import { exportStaticSvg } from '../io/svg-export'
import { importSvg } from '../io/svg-import'
import { importLottie } from '../io/lottie-import'
import { platform } from '../platform'
import type { FileFilter, FileHandle } from '../platform/types'
import { useDocumentStore } from '../store/document'
import { defaultModeForProject, enterMode } from '../store/mode'
import type { EditorMode } from '../store/mode'
import { usePlaybackStore } from '../store/playback'
import { useSelectionStore } from '../store/selection'
import { useTimelineStore } from '../store/timeline'
import { showToast, showToasts } from '../store/toasts'
import { measureMarkupBBox, releaseMarkupMeasurements } from './svg-measure'

export const PROJECT_FILE_EXTENSION = '.svg-editor.json'
/** Projects written before the rename from "SVG Motion"; still opened, never written. */
export const LEGACY_PROJECT_FILE_EXTENSION = '.svgmotion.json'

/** A lower-cased file name that either project extension claims. */
function isProjectFileName(lowerName: string): boolean {
  return lowerName.endsWith(PROJECT_FILE_EXTENSION) || lowerName.endsWith(LEGACY_PROJECT_FILE_EXTENSION)
}

/** Filters are rebuilt per call so a language switch renames the dialog entries. */
function projectSaveFilters(): FileFilter[] {
  return [{ name: t('file.filter.project'), extensions: ['svg-editor.json'] }]
}

/** Opening also has to offer the pre-rename extension. */
function projectOpenFilters(): FileFilter[] {
  return [{ name: t('file.filter.project'), extensions: ['svg-editor.json', 'svgmotion.json'] }]
}

function documentFilters(): FileFilter[] {
  return [
    { name: t('file.filter.documents'), extensions: ['svg-editor.json', 'svgmotion.json', 'svg', 'json'] },
    ...projectOpenFilters(),
    { name: t('file.filter.svg'), extensions: ['svg'] },
    { name: t('file.filter.lottie'), extensions: ['json'] },
  ]
}

function svgFilters(): FileFilter[] {
  return [{ name: t('file.filter.svg'), extensions: ['svg'] }]
}

function lottieFilters(): FileFilter[] {
  return [{ name: t('file.filter.lottie'), extensions: ['json'] }]
}

function safeName(name: string): string {
  const cleaned = name.trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ')
  return cleaned || t('export.untitled')
}

function downloadText(contents: string, filename: string, type: string): void {
  const url = URL.createObjectURL(new Blob([contents], { type }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}

function parseLottieText(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>
  } catch {
    throw new Error('Unable to import Lottie: the file is not valid JSON.')
  }
}

export function isSupportedDocumentFile(file: Pick<File, 'name'>): boolean {
  const name = file.name.toLowerCase()
  // `.json` already covers both project extensions as well as Lottie files.
  return name.endsWith('.svg') || isProjectFileName(name) || name.endsWith('.json')
}

/** The loading action, not the document, decides which mode the editor lands in. */
function replaceProject(project: Project, mode: EditorMode): void {
  useDocumentStore.getState().replaceProject(project, true)
  useSelectionStore.getState().clear()
  useTimelineStore.getState().clearKeyframes()
  usePlaybackStore.getState().pause()
  usePlaybackStore.getState().seek(0)
  enterMode(mode)
}

function resultWarnings(result: { warnings: string[]; warningMessages?: TranslationMessage[] }): Array<string | TranslationMessage> {
  return result.warningMessages ?? result.warnings
}

/** Loads any supported document text; returns true when it was a project file. */
function loadDocumentText(fileName: string, text: string): boolean {
  const lowerName = fileName.toLowerCase()
  if (isProjectFileName(lowerName)) {
    const result = deserializeProject(text)
    replaceProject(result.project, defaultModeForProject(result.project))
    showToasts(resultWarnings(result), 'warning')
    return true
  }
  if (lowerName.endsWith('.svg')) {
    applySvgText(fileName, text)
    return false
  }
  if (lowerName.endsWith('.json')) {
    applyLottieText(fileName, text)
    return false
  }
  showToast(msg('toast.chooseFile'), 'error')
  return false
}

/** Drag-and-drop entry point: the browser already handed us the file. */
export async function openDocumentFile(file: File): Promise<void> {
  try {
    loadDocumentText(file.name, await file.text())
  } catch {
    showToast(msg('toast.openFailed'), 'error')
  }
}

function applySvgText(fileName: string, text: string): void {
  const result: ReturnType<typeof importSvg> = (() => {
    try {
      return importSvg(text, { measureBBox: measureMarkupBBox })
    } finally {
      // The measurer mounts the imported document off-screen; drop it once done.
      releaseMarkupMeasurements()
    }
  })()
  const project = result.project.name === 'Imported SVG'
    ? { ...result.project, name: fileName.replace(/\.svg$/i, '') || t('io.importedSvgName') }
    : result.project
  replaceProject(project, 'design')
  showToasts(resultWarnings(result), 'warning')
}

function applyLottieText(fileName: string, text: string): void {
  const result = importLottie(parseLottieText(text))
  const project = result.project.name === 'Imported Lottie'
    ? { ...result.project, name: fileName.replace(/\.json$/i, '') || t('io.importedLottieName') }
    : result.project
  replaceProject(project, 'animate')
  showToasts(resultWarnings(result), 'warning')
}

/** File ▸ Open…: the host picks the file, so desktop saves can overwrite it. */
export async function openDocument(): Promise<void> {
  try {
    const picked = await platform.openFile({ filters: documentFilters() })
    if (!picked) return
    if (loadDocumentText(picked.handle.name, picked.text)) {
      useDocumentStore.getState().markSaved(picked.handle)
    }
  } catch {
    showToast(msg('toast.openFailed'), 'error')
  }
}

export async function importSvgDocument(): Promise<void> {
  try {
    const picked = await platform.openFile({ filters: svgFilters() })
    if (!picked) return
    applySvgText(picked.handle.name, picked.text)
  } catch {
    showToast(msg('toast.openFailed'), 'error')
  }
}

export async function importLottieDocument(): Promise<void> {
  try {
    const picked = await platform.openFile({ filters: lottieFilters() })
    if (!picked) return
    applyLottieText(picked.handle.name, picked.text)
  } catch {
    showToast(msg('toast.importLottieFailed'), 'error')
  }
}

export function createNewProject(): void {
  replaceProject(createBlankProject(), 'design')
}

export function openSampleProject(): void {
  replaceProject(createIntroSample(), 'animate')
}

function suggestedProjectName(project: Project, fileName: string | null): string {
  return fileName ?? `${safeName(project.name)}${PROJECT_FILE_EXTENSION}`
}

/**
 * Ctrl+S: writes back to the known file, otherwise falls through to Save As.
 * A file opened as `.svgmotion.json` keeps that name; only Save As renames.
 */
export async function saveProject(): Promise<boolean> {
  const state = useDocumentStore.getState()
  if (state.filePath !== null) {
    const handle: FileHandle = {
      path: state.filePath,
      name: suggestedProjectName(state.project, state.fileName),
    }
    try {
      if (await platform.saveFile(handle, serializeProject(state.project))) {
        useDocumentStore.getState().markSaved(handle)
        showToast(msg('toast.saved', { name: handle.name }), 'info')
        return true
      }
    } catch {
      showToast(msg('toast.saveFailed'), 'error')
      return false
    }
  }
  return saveProjectAs()
}

export async function saveProjectAs(): Promise<boolean> {
  const state = useDocumentStore.getState()
  try {
    const handle = await platform.saveFileAs({
      suggestedName: suggestedProjectName(state.project, state.fileName),
      filters: projectSaveFilters(),
      text: serializeProject(state.project),
    })
    if (!handle) return false
    useDocumentStore.getState().markSaved(handle)
    showToast(msg('toast.saved', { name: handle.name }), 'info')
    return true
  } catch {
    showToast(msg('toast.saveFailed'), 'error')
    return false
  }
}

export function exportSvgFile(project: Project, timeMs?: number): void {
  downloadText(exportStaticSvg(project, timeMs), `${safeName(project.name)}.svg`, 'image/svg+xml')
}
