// SPDX-License-Identifier: Apache-2.0
// The canvas preview width of a website or an app (docs/spec/editors.md, Auto layout and
// breakpoints): the editor's view, never saved or undone.
import { resolveKind } from '../../export/html/kind'
import { breakpointAt, BREAKPOINTS, type Width } from '../../layout/breakpoints'
import { resolvedPage } from '../../layout/render'
import { resolveLayout, type MeasureText } from '../../layout/resolve'
import { editor, findElement } from '../../store/editorStore.svelte'
import { isRtlDocument } from '../../layout/direction'
import type { ArtboardDocument, Page } from '../../types'
import { estimateTextHeight } from './measure'

export const MIN_PREVIEW = 320

/** the browser window's size, for Fit to screen (kept here: svelte/reactivity/window also
 * reads matchMedia when it loads, which test environments lack) */
const windowSize = $state({ width: 0, height: 0 })
if (typeof window !== 'undefined') {
  const read = () => {
    windowSize.width = window.innerWidth
    windowSize.height = window.innerHeight
  }
  read()
  window.addEventListener('resize', read)
}

export const MAX_PREVIEW = 1920

/** a preview width in range, in whole px */
export const clampPreview = (w: number): number =>
  Math.round(Math.min(MAX_PREVIEW, Math.max(MIN_PREVIEW, w)))

export interface Preset {
  /** the English key of its name */
  label: string
  /** the English key of its tooltip, with {width} and {height} */
  title: string
  icon: 'screen' | 'desktop' | 'laptop' | 'tablet' | 'phone' | 'small' | 'large'
  width: number
  /** the viewport's height the frame shows */
  height: number
}

/** the Desktop preset's height, the design height of a website */
const DESIGN_HEIGHT = 900

/** a preset's tooltip: its name and size */
const TITLE = '{name}: {width} × {height} px'

/** the switch's sizes: a website's own screen (the browser window), desktop, laptop, tablet and
 * phone; an app's phones and tablet */
export function presetsFor(
  kind: 'site' | 'app',
  docWidth: number,
  screen?: { width: number; height: number },
): Preset[] {
  const p = (label: string, icon: Preset['icon'], width: number, height: number): Preset => ({
    label,
    title: TITLE,
    icon,
    width,
    height,
  })
  if (kind === 'app')
    return [
      p('Small phone', 'small', 360, 780),
      p('Phone', 'phone', 390, 844),
      p('Large phone', 'large', 430, 932),
      p('Tablet', 'tablet', 768, 1024),
    ]
  return [
    ...(screen
      ? [
          p(
            'Fit to screen',
            'screen',
            clampPreview(screen.width),
            Math.round(Math.min(MAX_PREVIEW_HEIGHT, Math.max(MIN_PREVIEW_HEIGHT, screen.height))),
          ),
        ]
      : []),
    p('Desktop', 'desktop', docWidth, DESIGN_HEIGHT),
    p('Laptop', 'laptop', 1024, 768),
    p('Tablet', 'tablet', BREAKPOINTS.tablet.preview, 1024),
    p('Phone', 'phone', BREAKPOINTS.phone.preview, 844),
  ]
}

export const MIN_PREVIEW_HEIGHT = 320
export const MAX_PREVIEW_HEIGHT = 2400

interface PreviewLayout {
  boxes: ReturnType<typeof resolveLayout>['boxes']
  height: number
  /** the page as drawn: every element at its box (for outlines and hit areas) */
  page: Page
}

class Preview {
  /** null: the document's own width (the stored design) */
  #width = $state<number | null>(null)
  /** the viewport's height the frame shows; null: no frame, the whole page */
  #height = $state<number | null>(null)
  /** text heights the canvas measured at a preview width, by `id@width@size` */
  #heights = $state.raw(new Map<string, number>())
  /** the collapsed menu (a group's id) shown open on the canvas */
  openMenu = $state<string | null>(null)
  /** a picture whose focal point the next click on it sets */
  focalPick = $state<string | null>(null)

  get width(): number {
    return this.#width ?? editor.doc.width
  }
  get height(): number | null {
    return this.offered ? this.#height : null
  }
  setHeight(height: number | null) {
    this.#height =
      height === null
        ? null
        : Math.round(Math.min(MAX_PREVIEW_HEIGHT, Math.max(MIN_PREVIEW_HEIGHT, height)))
  }
  /** a website or an app: the switch and the preview are offered */
  get kind(): 'site' | 'app' | null {
    const kind = resolveKind(editor.doc)
    return kind === 'site' || kind === 'app' ? kind : null
  }
  /** the viewport's height of the stored design: its preset's (the switch's size at the
   *  document's width), else the desktop's */
  get designHeight(): number {
    const kind = this.kind ?? 'site'
    const at = presetsFor(kind, editor.doc.width).find((p) => p.width === editor.doc.width)
    return at?.height ?? DESIGN_HEIGHT
  }
  get offered(): boolean {
    return this.kind !== null
  }
  get presets(): Preset[] {
    const w = windowSize.width
    const h = windowSize.height
    const screen = w && h ? { width: w, height: h } : undefined
    return this.kind ? presetsFor(this.kind, editor.doc.width, screen) : []
  }
  /** drawn at another width than the stored design's */
  get active(): boolean {
    return this.#width !== null && this.#width !== editor.doc.width && this.offered
  }
  /** the breakpoint edits write to */
  get bp(): Width {
    if (!this.active) return 'desktop'
    return breakpointAt(this.width, this.kind ?? 'site')
  }

  set(width: number | null) {
    const w = width === null ? null : clampPreview(width)
    this.#width = w === null || w === editor.doc.width ? null : w
  }

  /** a switch button: this width and height; the zoom stays (the canvas keeps the page
   *  centred) */
  show(width: number, height: number | null = null) {
    this.set(width)
    this.setHeight(height)
  }

  reset() {
    this.openMenu = null
    this.focalPick = null
    this.#width = null
    this.#height = null
    this.#heights = new Map()
  }

  measure: MeasureText = (el, width, fontSize) =>
    this.#heights.get(`${el.id}@${Math.round(width)}@${fontSize}`) ??
    estimateTextHeight(el, width, fontSize)

  /** the canvas measured text boxes drawn at the preview width (id → height), all at once */
  noteHeights(heights: Map<string, number>) {
    const layout = this.layout
    let next: Map<string, number> | null = null
    for (const [id, height] of heights) {
      const box = layout?.boxes.get(id)
      const el = box && layout?.page && findElement(layout.page, id)
      if (!box || !el || el.type !== 'text') continue
      const key = `${id}@${Math.round(box.width)}@${el.fontSize}`
      const had = this.#heights.get(key)
      if (had !== undefined && Math.abs(had - height) <= 0.5) continue
      next ??= new Map(this.#heights)
      next.set(key, height)
    }
    if (next) this.#heights = next
  }

  #layout = $derived.by((): PreviewLayout | null => {
    if (!this.active) return null
    const page = editor.page
    if (!page) return null
    return previewLayout(
      editor.doc,
      page,
      this.width,
      this.measure,
      this.kind ?? 'site',
      this.height ?? undefined,
    )
  })
  get layout(): PreviewLayout | null {
    return this.#layout
  }
}

/**
 * A page laid out at a preview width: in the document's direction, so a right-to-left page
 * runs its rows right to left as its export does (docs/spec/auto-layout.md, Principles 1)
 */
export function previewLayout(
  doc: Pick<ArtboardDocument, 'width' | 'height' | 'pages'>,
  page: Page,
  width: number,
  measure: MeasureText,
  kind: 'site' | 'app',
  viewportHeight?: number,
): PreviewLayout {
  const { boxes, height } = resolveLayout(page, width, measure, {
    designWidth: doc.width,
    designHeight: doc.height,
    kind,
    viewportHeight,
    rtl: isRtlDocument(doc),
  })
  return { boxes, height, page: resolvedPage(page, boxes, width, doc.width, kind) }
}

export const preview = new Preview()
