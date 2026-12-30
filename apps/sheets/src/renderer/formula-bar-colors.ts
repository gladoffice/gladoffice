// SPDX-License-Identifier: Apache-2.0
/**
 * The formula bar is part of the interface, so its field follows the theme while the grid's
 * canvas stays light (docs/spec/shell.md, UI consistency; light-canvas.ts). The field's canvas
 * paints no paper of its own: the bar's surface, set in univer-overrides.css, shows through.
 * What it does paint (the cell's own font colours, a formula's references, caret, selection)
 * was chosen for white paper, so each colour that is hard to read on the surface is changed.
 */
import { ColorKit, DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY, ThemeService } from '@univerjs/core'
import { DocBackground, IRenderManagerService } from '@univerjs/engine-render'

import type { UniverRuntime } from './univer-state'

const READABLE = 4.5

/** `color` as it is when it reads on `surface`; else a grey becomes `text`, and any other colour
    is mixed with `text` as far as needed, so the references of a formula stay told apart. */
export function readableOn(surface: string, text: string, color: string): string {
  const reads = (one: ColorKit | string) => ColorKit.getContrastRatio(one, surface) >= READABLE
  const own = new ColorKit(color)
  if (!own.isValid) return color
  const { r, g, b, a = 1 } = own.toRgb()
  const grey = r === g && g === b
  // the system's selection colour: Univer paints it over the text, some systems' nearly opaque
  if (a < 1 && !grey) return own.setAlpha(Math.min(a, 0.3)).toRgbString()
  if (reads(color)) return color
  if (grey) return new ColorKit(text).setAlpha(a).toRgbString()
  let mixed = own
  for (let share = 0.1; share < 1 && !reads(mixed); share += 0.1)
    mixed = ColorKit.mix(color, text, share)
  return mixed.toHexString()
}

export function installFormulaBarColors(runtime: UniverRuntime): void {
  const injector = runtime.univer.__getInjector()
  const readable = new Map<string, string>()
  injector.get(ThemeService).darkMode$.subscribe(() => readable.clear())
  const canvasColorService = {
    getRenderColor(color: string) {
      let shown = readable.get(color)
      if (shown === undefined) {
        const tokens = getComputedStyle(document.documentElement)
        const token = (name: string) => tokens.getPropertyValue(name).trim()
        shown = readableOn(token('--surface'), token('--text'), color)
        readable.set(color, shown)
      }
      return shown
    },
  }
  injector
    .get(IRenderManagerService)
    .created$.subscribe(({ unitId, engine, scene, components }) => {
      if (unitId !== DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY) return
      // Univer has one colour service for all canvases, and a context keeps the one it was made
      // with: this canvas gets its own, and its text layer paints on it with no cache canvas
      Object.assign(engine.getCanvas().getContext(), { _canvasColorService: canvasColorService })
      for (const layer of scene.getLayers()) layer.disableCache()
      for (const component of components.values())
        if (component instanceof DocBackground) component.hide()
    })
}
