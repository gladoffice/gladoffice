import type { FileFilter, FileHandle, Platform } from './types'

/**
 * Browser implementation: `<input type=file>` for opening, and either the File
 * System Access API (Chromium) or a download anchor for saving. When the File
 * System Access API is present the picked handle is remembered under a
 * synthetic path so `saveFile` can overwrite the same file in place; without it
 * every save is a fresh download and `handle.path` stays null.
 */

interface WritableFileLike {
  write(contents: string): Promise<void>
  close(): Promise<void>
}

interface SaveFileHandleLike {
  name?: string
  createWritable(): Promise<WritableFileLike>
}

interface SaveFilePickerOptions {
  suggestedName?: string
  types?: { description: string; accept: Record<string, string[]> }[]
}

type SaveFilePicker = (options?: SaveFilePickerOptions) => Promise<SaveFileHandleLike>

const FSA_PATH_PREFIX = 'fsa:'
const handles = new Map<string, SaveFileHandleLike>()
let handleSequence = 0

function mimeTypeFor(filename: string): string {
  const lower = filename.toLowerCase()
  if (lower.endsWith('.svg')) return 'image/svg+xml'
  if (lower.endsWith('.json')) return 'application/json'
  return 'text/plain'
}

function acceptAttribute(filters: FileFilter[]): string {
  const extensions = filters.flatMap((filter) => filter.extensions.map((extension) => `.${extension.replace(/^\./, '')}`))
  return [...new Set(extensions)].join(',')
}

function pickerTypes(filters: FileFilter[], filename: string): SaveFilePickerOptions['types'] {
  const mimeType = mimeTypeFor(filename)
  return filters.map((filter) => ({
    description: filter.name,
    accept: { [mimeType]: filter.extensions.map((extension) => `.${extension.replace(/^\./, '')}`) },
  }))
}

function savePicker(): SaveFilePicker | null {
  if (typeof window === 'undefined') return null
  const picker = (window as unknown as { showSaveFilePicker?: SaveFilePicker }).showSaveFilePicker
  return typeof picker === 'function' ? picker : null
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && (error.name === 'AbortError' || error.name === 'NotAllowedError')
}

function rememberHandle(handle: SaveFileHandleLike, name: string): FileHandle {
  const path = `${FSA_PATH_PREFIX}${++handleSequence}:${name}`
  handles.set(path, handle)
  return { path, name }
}

async function writeHandle(handle: SaveFileHandleLike, text: string): Promise<void> {
  const writable = await handle.createWritable()
  await writable.write(text)
  await writable.close()
}

function downloadText(text: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: mimeTypeFor(filename) }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}

function pickFile(filters: FileFilter[]): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    const accept = acceptAttribute(filters)
    if (accept) input.accept = accept
    input.style.display = 'none'
    let settled = false
    const finish = (file: File | null) => {
      if (settled) return
      settled = true
      input.remove()
      resolve(file)
    }
    input.addEventListener('change', () => finish(input.files?.[0] ?? null))
    input.addEventListener('cancel', () => finish(null))
    document.body.appendChild(input)
    input.click()
  })
}

export const webPlatform: Platform = {
  isDesktop: false,

  async openFile({ filters }) {
    const file = await pickFile(filters)
    if (!file) return null
    return { handle: { path: null, name: file.name }, text: await file.text() }
  },

  async saveFileAs({ suggestedName, filters, text }) {
    const picker = savePicker()
    if (picker) {
      try {
        const handle = await picker({ suggestedName, types: pickerTypes(filters, suggestedName) })
        await writeHandle(handle, text)
        return rememberHandle(handle, handle.name ?? suggestedName)
      } catch (error) {
        // A dismissed picker is not a failure; anything else falls back to a download.
        if (isAbort(error)) return null
      }
    }
    downloadText(text, suggestedName)
    return { path: null, name: suggestedName }
  },

  async saveFile(handle, text) {
    if (handle.path === null) return false
    const target = handles.get(handle.path)
    if (!target) return false
    try {
      await writeHandle(target, text)
      return true
    } catch {
      // A revoked permission or vanished file falls back to a fresh Save As.
      return false
    }
  },

  async chooseSavePath() {
    // A browser download never exposes where the file lands, so callers that
    // need a real path (video export) stay desktop-only.
    return null
  },

  setWindowTitle(title) {
    document.title = title
  },

  onCloseRequested(_cb) {
    // The browser owns the confirmation UI and never waits for a promise, so
    // the callback cannot decide here: callers register this only while the
    // document is dirty, and the native prompt asks the question.
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
      return ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  },
}

/** Test seam: forgets every File System Access handle remembered so far. */
export function resetWebFileHandles(): void {
  handles.clear()
  handleSequence = 0
}
