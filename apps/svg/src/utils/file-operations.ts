import { msg, t } from '../i18n'
import type { TranslationMessage } from '../i18n'
import { createBlankProject } from '../model/factories'
import type { Project } from '../model/types'
import { createIntroSample } from '../samples/intro'
import { showToast, showToasts } from '../components/Toasts'
import { deserializeProject, serializeProject } from '../io/project-file'
import { exportStaticSvg } from '../io/svg-export'
import { importSvg } from '../io/svg-import'
import { importLottie } from '../io/lottie-import'
import { useDocumentStore } from '../store/document'
import { usePlaybackStore } from '../store/playback'
import { useSelectionStore } from '../store/selection'
import { useTimelineStore } from '../store/timeline'

export const PROJECT_FILE_EXTENSION = '.svgmotion.json'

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
  return name.endsWith('.svg') || name.endsWith('.json')
}

function replaceProject(project: Project): void {
  useDocumentStore.getState().replaceProject(project, true)
  useSelectionStore.getState().clear()
  useTimelineStore.getState().clearKeyframes()
  usePlaybackStore.getState().pause()
  usePlaybackStore.getState().seek(0)
}

function resultWarnings(result: { warnings: string[]; warningMessages?: TranslationMessage[] }): Array<string | TranslationMessage> {
  return result.warningMessages ?? result.warnings
}

export async function openDocumentFile(file: File): Promise<void> {
  try {
    const text = await file.text()
    const lowerName = file.name.toLowerCase()
    const result = lowerName.endsWith(PROJECT_FILE_EXTENSION)
      ? deserializeProject(text)
      : lowerName.endsWith('.svg')
        ? importSvg(text)
        : lowerName.endsWith('.json')
          ? importLottie(parseLottieText(text))
          : null
    if (!result) {
      showToast(msg('toast.chooseFile'), 'error')
      return
    }
    const project = lowerName.endsWith('.svg') && result.project.name === 'Imported SVG'
      ? { ...result.project, name: file.name.replace(/\.svg$/i, '') || t('io.importedSvgName') }
      : lowerName.endsWith('.json') && !lowerName.endsWith(PROJECT_FILE_EXTENSION)
        && result.project.name === 'Imported Lottie'
        ? { ...result.project, name: file.name.replace(/\.json$/i, '') || t('io.importedLottieName') }
        : result.project
    replaceProject(project)
    showToasts(resultWarnings(result), 'warning')
  } catch {
    showToast(msg('toast.openFailed'), 'error')
  }
}

export async function importLottieFile(file: File): Promise<void> {
  try {
    const text = await file.text()
    const result = importLottie(parseLottieText(text))
    const project = result.project.name === 'Imported Lottie'
      ? { ...result.project, name: file.name.replace(/\.json$/i, '') || t('io.importedLottieName') }
      : result.project
    replaceProject(project)
    showToasts(resultWarnings(result), 'warning')
  } catch {
    showToast(msg('toast.importLottieFailed'), 'error')
  }
}

export function createNewProject(): void {
  replaceProject(createBlankProject())
}

export function openSampleProject(): void {
  replaceProject(createIntroSample())
}

export function saveProjectFile(project: Project): void {
  downloadText(
    serializeProject(project),
    `${safeName(project.name)}${PROJECT_FILE_EXTENSION}`,
    'application/json',
  )
}

export function exportSvgFile(project: Project, timeMs?: number): void {
  downloadText(exportStaticSvg(project, timeMs), `${safeName(project.name)}.svg`, 'image/svg+xml')
}
