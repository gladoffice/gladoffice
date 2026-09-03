import { webPlatform } from './web'
import type { Platform } from './types'

export type { FileFilter, FileHandle, Platform } from './types'
export { browserRasterizer } from './rasterize'

/** Tauri injects `__TAURI_INTERNALS__` into the webview before the app boots. */
export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

let desktopImplementation: Promise<Platform> | null = null

function desktop(): Promise<Platform> {
  desktopImplementation ??= import('./tauri').then((module) => module.tauriPlatform)
  return desktopImplementation
}

/**
 * Desktop façade with the same synchronous shape as the web platform: the
 * Tauri module is imported on first use so a plain browser build never
 * downloads it.
 */
function lazyDesktopPlatform(): Platform {
  return {
    isDesktop: true,
    openFile: (opts) => desktop().then((impl) => impl.openFile(opts)),
    saveFileAs: (opts) => desktop().then((impl) => impl.saveFileAs(opts)),
    saveFile: (handle, text) => desktop().then((impl) => impl.saveFile(handle, text)),
    chooseSavePath: (opts) => desktop().then((impl) => impl.chooseSavePath(opts)),
    setWindowTitle(title) {
      void desktop().then((impl) => impl.setWindowTitle(title))
    },
    onCloseRequested(cb) {
      let dispose: (() => void) | null = null
      let cancelled = false
      void desktop().then((impl) => {
        if (cancelled) return
        dispose = impl.onCloseRequested(cb)
      })
      return () => {
        cancelled = true
        dispose?.()
        dispose = null
      }
    },
  }
}

export const platform: Platform = isTauriRuntime() ? lazyDesktopPlatform() : webPlatform
