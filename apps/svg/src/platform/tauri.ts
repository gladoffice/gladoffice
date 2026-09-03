import { open, save } from '@tauri-apps/plugin-dialog'
import { readTextFile, writeTextFile } from '@tauri-apps/plugin-fs'
import { getCurrentWindow } from '@tauri-apps/api/window'
import type { Platform } from './types'

/**
 * Desktop implementation, loaded lazily so the browser bundle never pulls the
 * Tauri runtime in. Paths are real filesystem paths, which makes `saveFile` an
 * in-place overwrite and gives the window a native title and close guard.
 */

function baseName(path: string): string {
  const separator = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return separator === -1 ? path : path.slice(separator + 1)
}

export const tauriPlatform: Platform = {
  isDesktop: true,

  async openFile({ filters }) {
    const path = await open({ multiple: false, directory: false, filters })
    if (typeof path !== 'string') return null
    return { handle: { path, name: baseName(path) }, text: await readTextFile(path) }
  },

  async saveFileAs({ suggestedName, filters, text }) {
    const path = await save({ defaultPath: suggestedName, filters })
    if (typeof path !== 'string') return null
    await writeTextFile(path, text)
    return { path, name: baseName(path) }
  },

  async saveFile(handle, text) {
    if (handle.path === null) return false
    await writeTextFile(handle.path, text)
    return true
  },

  async chooseSavePath({ suggestedName, filters }) {
    const path = await save({ defaultPath: suggestedName, filters })
    return typeof path === 'string' ? path : null
  },

  setWindowTitle(title) {
    void getCurrentWindow().setTitle(title)
  },

  onCloseRequested(cb) {
    let unlisten: (() => void) | null = null
    let cancelled = false
    // Tauri awaits the handler before destroying the window, so an in-app
    // dialog can take as long as it needs to answer.
    void getCurrentWindow()
      .onCloseRequested(async (event) => {
        if (!await cb()) event.preventDefault()
      })
      .then((stop) => {
        if (cancelled) stop()
        else unlisten = stop
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
      unlisten?.()
      unlisten = null
    }
  },
}
