// SPDX-License-Identifier: Apache-2.0
// The canvas preview width of a website or an app (docs/spec/editors.md, Auto layout and
// breakpoints): the editor's view, never saved or undone.
import { resolveKind } from '../../export/html/kind'
import { breakpointAt, BREAKPOINTS, type Width } from '../../layout/breakpoints'
import { resolvedPage } from '../../layout/render'
import { resolveLayout, type MeasureText } from '../../layout/resolve'
import { editor, findElement } from '../../store/editorStore.svelte'
import type { Page } from '../../types'
import { estimateTextHeight } from './measure'
import { pageHeight } from '../../utils/pages'

export const MIN_PREVIEW = 320
export const MAX_PREVIEW = 1920

/** a preview width in range, in whole px */
export const clampPreview = (w: number): number =>
  Math.round(Math.min(MAX_PREVIEW, Math.max(MIN_PREVIEW, w)))

export interface Preset {
  /** the English key of its name */
  label: string
  /** the English key of its tooltip, with {width} and {height} */
  title: string
  icon: 'desktop' | 'laptop' | 'tablet' | 'phone' | 'small' | 'large'
  width: number
  /** the viewport's height the frame shows */
  height: number
}

/** a preset's tooltip: its name and size */
const TITLE = '{name}: {width} × {height} px'

/** the switch's sizes: a website's desktop, laptop, tablet and phone; an app's phones and tablet */
export function presetsFor(kind: 'site' | 'app', docWidth: number): Preset[] {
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
    p('Desktop', 'desktop', docWidth, 900),
    p('Laptop', 'laptop', 1024, 768),
    p('Tablet', 'tablet', BREAKPOINTS.tablet.preview, 1024),
    p('Phone', 'phone', BREAKPOINTS.phone.preview, 844),
  ]
}

export const MIN_PREVIEW_HEIGHT = 320
export const MAX_PREVIEW_HEIGHT = 2400

export interface PreviewLayout {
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
  /** bumped by the switch: the canvas fits the page to the new width */
  fitTick = $state(0)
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
  get offered(): boolean {
    return this.kind !== null
  }
  get presets(): Preset[] {
    return this.kind ? presetsFor(this.kind, editor.doc.width) : []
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

  /** a switch button: this width, fitted to the canvas */
  show(width: number, height: number | null = null) {
    this.set(width)
    this.setHeight(height)
    this.fitTick++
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

  /** the canvas measured a text box drawn at the preview width */
  noteHeight(id: string, height: number) {
    const box = this.layout?.boxes.get(id)
    const el = box && this.layout?.page && findElement(this.layout.page, id)
    if (!box || !el || el.type !== 'text') return
    const key = `${id}@${Math.round(box.width)}@${el.fontSize}`
    const had = this.#heights.get(key)
    if (had !== undefined && Math.abs(had - height) <= 0.5) return
    const next = new Map(this.#heights)
    next.set(key, height)
    this.#heights = next
  }

  #layout = $derived.by((): PreviewLayout | null => {
    if (!this.active) return null
    const stored = editor.page
    if (!stored) return null
    // a page without its own height is the document's height (constraints measure from it)
    const page =
      stored.height === undefined ? { ...stored, height: pageHeight(editor.doc, stored) } : stored
    const width = this.width
    const kind = this.kind ?? 'site'
    const { boxes, height } = resolveLayout(page, width, this.measure, {
      designWidth: editor.doc.width,
      kind,
      viewportHeight: this.height ?? undefined,
    })
    return { boxes, height, page: resolvedPage(page, boxes, width, editor.doc.width, kind) }
  })
  get layout(): PreviewLayout | null {
    return this.#layout
  }
}

export const preview = new Preview()
