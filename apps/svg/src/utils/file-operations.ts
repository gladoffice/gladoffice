import { createDefaultProject } from '../model/factories'
import type { Project } from '../model/types'
import { showToast, showToasts } from '../components/Toasts'
import { deserializeProject, serializeProject } from '../io/project-file'
import { exportStaticSvg } from '../io/svg-export'
import { importSvg } from '../io/svg-import'
import { useDocumentStore } from '../store/document'
import { useSelectionStore } from '../store/selection'

export const PROJECT_FILE_EXTENSION = '.svgmotion.json'

function safeName(name: string): string {
  const cleaned = name.trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ')
  return cleaned || 'Untitled motion'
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

export function isSupportedDocumentFile(file: Pick<File, 'name'>): boolean {
  const name = file.name.toLowerCase()
  return name.endsWith('.svg') || name.endsWith(PROJECT_FILE_EXTENSION)
}

export async function openDocumentFile(file: File): Promise<void> {
  try {
    const text = await file.text()
    const lowerName = file.name.toLowerCase()
    const result = lowerName.endsWith(PROJECT_FILE_EXTENSION)
      ? deserializeProject(text)
      : lowerName.endsWith('.svg')
        ? importSvg(text)
        : null
    if (!result) {
      showToast('Choose an .svg or .svgmotion.json file.', 'error')
      return
    }
    const project = lowerName.endsWith('.svg') && result.project.name === 'Imported SVG'
      ? { ...result.project, name: file.name.replace(/\.svg$/i, '') || 'Imported SVG' }
      : result.project
    useDocumentStore.getState().replaceProject(project, true)
    useSelectionStore.getState().clear()
    showToasts(result.warnings, 'warning')
  } catch (error) {
    showToast(error instanceof Error ? error.message : 'Unable to open that file.', 'error')
  }
}

export function createNewProject(): void {
  useDocumentStore.getState().replaceProject(createDefaultProject(), true)
  useSelectionStore.getState().clear()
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
