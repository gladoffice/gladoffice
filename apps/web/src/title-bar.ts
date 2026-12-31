// SPDX-License-Identifier: Apache-2.0
// The top bar is the title bar of the desktop app and of the installed web app
// (docs/spec/shell.md, Header, The bar is the title bar; docs/spec/desktop.md, Window frame).

/**
 * The desktop app's window frame: `own` on Windows and Linux, where the window has no
 * native title bar and the bar ends in its own window buttons, unless the system draws them
 * over it (Windows, the overlay below); `mac` on macOS, where the traffic lights sit over the
 * bar; undefined in a browser and in the phone app.
 */
type WindowFrame = 'own' | 'mac' | undefined

export function windowFrame(app: string | undefined, userAgent: string): WindowFrame {
  if (app !== 'desktop') return undefined
  return /Macintosh|Mac OS X/.test(userAgent) ? 'mac' : 'own'
}

/** `navigator.windowControlsOverlay` (Chromium and Edge, an installed app; Electron on Windows). */
export interface ControlsOverlay extends EventTarget {
  readonly visible: boolean
  getTitlebarAreaRect(): { x: number; width: number; height: number }
}

interface Root {
  dataset: DOMStringMap
  style: Pick<CSSStyleDeclaration, 'setProperty' | 'removeProperty'>
}

const AREA = ['x', 'width', 'height'] as const

/**
 * While the window controls overlay is on, marks the root (`data-title-bar-overlay`) and
 * gives the CSS the title bar area, which it reads from `env(titlebar-area-*)` first;
 * turning the overlay off (`geometrychange`) returns the normal bar. Returns the stop.
 */
export function followControlsOverlay(
  root: Root,
  overlay: ControlsOverlay | undefined,
  onChange?: (visible: boolean) => void,
): () => void {
  if (!overlay) return () => {}
  const apply = () => {
    if (overlay.visible) {
      const area = overlay.getTitlebarAreaRect()
      root.dataset.titleBarOverlay = ''
      for (const key of AREA) root.style.setProperty(`--title-bar-${key}`, `${area[key]}px`)
    } else {
      delete root.dataset.titleBarOverlay
      for (const key of AREA) root.style.removeProperty(`--title-bar-${key}`)
    }
    onChange?.(overlay.visible)
  }
  apply()
  overlay.addEventListener('geometrychange', apply)
  return () => overlay.removeEventListener('geometrychange', apply)
}
