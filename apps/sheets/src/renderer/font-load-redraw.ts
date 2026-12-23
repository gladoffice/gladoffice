// SPDX-License-Identifier: Apache-2.0
/**
 * Redraws the grid once a font it already measured has loaded (docs/spec/fonts.md,
 * Sheets). Univer measures each font string once (`FontCache`) and keeps each cell's
 * layout in its sheet skeleton, so a cell laid out while its GladOffice font was still
 * loading keeps the fallback face's widths until both are dropped. Canvas text never
 * starts a font download itself: the font's loads come from `gladoffice-fonts.ts`.
 */
import { FontCache, IRenderManagerService } from '@univerjs/engine-render'
import { SheetSkeletonService } from '@univerjs/sheets'
import type { UniverRuntime } from './univer-state'
import { CANVAS_SCOPE_PREFIX } from './cell-font-fallback'

type Measures = Map<string, unknown>

/** Univer's font string names the cell's family first: `<style> <weight> <size>pt <family>, …`. */
function namesFirst(fontString: string, family: string): boolean {
  const first = fontString.split(',', 1)[0]!.trim()
  return first.endsWith(` ${family}`) || first.endsWith(` "${family}"`)
}

/** The script faces every canvas font ends in (web/lazy-fonts.ts): no font string names them. */
const SCRIPT_FACES = ['Noto Sans CJK GO', 'Noto Sans Arabic']

/** Drops the measurements made in any of `families`; true when there were some. */
export function forgetMeasurements(
  families: ReadonlySet<string>,
  cache: Measures = FontCache.globalFontMeasureCache,
): boolean {
  let dropped = false
  const any = SCRIPT_FACES.some((family) => families.has(family))
  for (const fontString of [...cache.keys()]) {
    if (!any && ![...families].some((family) => namesFirst(fontString, family))) continue
    cache.delete(fontString)
    dropped = true
  }
  return dropped
}

/** Every sheet lays its cells out again; the visible one repaints now. */
export function redrawGrid(runtime: UniverRuntime): void {
  const workbook = runtime.univerAPI.getActiveWorkbook()
  if (!workbook) return
  try {
    const injector = runtime.univer.__getInjector()
    for (const skeleton of injector
      .get(SheetSkeletonService)
      .getSkeletonsByUnitId(workbook.getId()))
      skeleton.resetCache()
    // the render unit exists once the workbook has drawn
    if (injector.get(IRenderManagerService).getRenderById(workbook.getId()))
      workbook.getActiveSheet().refreshCanvas()
  } catch {
    // render modules not registered yet: the first paint measures afresh anyway
  }
}

/**
 * Listens for finished font loads and redraws when the grid measured one of those
 * fonts. Loads that finish together redraw once. Returns the disposer.
 * WebKit (26.5) fires `loading` but never `loadingdone`, so the end is `fonts.ready`.
 */
export function installFontLoadRedraw(
  redraw: () => void,
  fonts: FontFaceSet | undefined = globalThis.document?.fonts,
  measures: () => Measures = () => FontCache.globalFontMeasureCache,
): () => void {
  if (!fonts) return () => {}
  const loaded = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | undefined
  const flush = () => {
    timer = undefined
    const families = new Set(loaded)
    loaded.clear()
    if (forgetMeasurements(families, measures())) redraw()
  }
  const isLoaded = (face: FontFace) => face.status === 'loaded'
  const known = new WeakSet([...fonts].filter(isLoaded))
  let disposed = false
  const onLoading = async () => {
    await fonts.ready
    if (disposed) return
    for (const face of fonts) {
      if (!isLoaded(face) || known.has(face)) continue
      known.add(face)
      loaded.add(face.family.replace(/^["']|["']$/g, '').replace(CANVAS_SCOPE_PREFIX, ''))
    }
    timer ??= setTimeout(flush, 16)
  }
  fonts.addEventListener('loading', onLoading)
  // no event comes for a load that began before: at a cold start the fonts are on their way
  if (fonts.status === 'loading') void onLoading()
  return () => {
    disposed = true
    fonts.removeEventListener('loading', onLoading)
    if (timer) clearTimeout(timer)
  }
}
