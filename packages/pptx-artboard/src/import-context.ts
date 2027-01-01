// SPDX-License-Identifier: Apache-2.0
// PPTX import: the report, the source and options, and the per-slide context (import.ts).
import type {
  CanvasElement,
  DocTheme,
  EffectSound,
  LineCap,
  LineElement,
  MasterPage,
  MediaElement,
} from '@gladoffice/artboard/model'
import {
  elementSpid,
  type ChartBook,
  type LinkTarget,
  type SlideBundle,
  type SlideElement,
  type TextElement as PptxText,
} from '@gladoffice/pptx-engine'
import type { ArrowEndRender, FontMetricsProvider, RenderNode } from '@gladoffice/pptx-render'
import type { CompatReason } from './compat'
import type { TableStyleContext } from './table-styles'
import type { CommentRef } from './comments'
import type { EmbeddedFont } from './embedded-fonts'
import type { FileEffects } from './file-effects'
import type { ImportPicture } from './import-pictures'
import { frameMarkers } from './frame'

export { note } from './import-pictures'

export interface ImportReportItem {
  /** e.g. 'text.vertical-align', 'picture.stretched-crop' */
  code: string
  severity: 'info' | 'approx' | 'lost'
  /** 0-based */
  slide: number
  count: number
}

export interface ImportReport {
  /** what the editor cannot edit yet: shown as a picture or placeholder, kept on save */
  compat: CompatReason[]
  items: ImportReportItem[]
}

/**
 * Where each page and top-level element came from, for saving onto the original
 * (docs/spec/pptx-mapping.md, Saving onto the original): the slide part of a page, and
 * per element the shape ids (`p:cNvPr id`) it was written as, or `decoration` (drawn by
 * the master or layout).
 */
export interface PptxSource {
  startupShow?: number
  pages: Record<
    string,
    {
      slide: string
      loopingSound?: EffectSound
      elements: Record<string, number[] | 'decoration'>
      /** each child of a top-level group: the shape ids of what it is in that group */
      children?: Record<string, number[]>
      /** the time node ids of the sequences the model has: clicks on objects start them, and a
       * save writes them again (docs/spec/pptx-mapping.md, Triggers) */
      triggers?: number[]
      /** each comment's place in the slide's comments part */
      comments?: Record<string, CommentRef>
    }
  >
  cachedCharts?: Set<string>
  /** by element id, the charts whose data a save changed, as they were before the first such save:
   * an undo gets back what that wrote over in the workbook, its formulas */
  firstCharts?: Map<string, ChartBook>
  /** master pages by id: the master or layout part, and the shape ids there of each element and
   * of the children of its groups */
  masters?: Record<
    string,
    {
      part: string
      elements: Record<string, number[]>
      children?: Record<string, number[]>
      /** shapes a save took out, by element id, as they were and the shape each was right above:
       * an undo puts them back */
      gone?: Record<string, { el: CanvasElement; xml: string; above?: number }>
    }
  >
  /** the effects a save writes as the file had them */
  effects?: FileEffects
  /** a file with living pictures: the clips some of them are there, by element id */
  living?: Record<string, MediaElement>
  /** the layouts saves took out of the file, by page id, as they were: an undo puts them back */
  removed?: Record<string, RemovedLayout>
}

export interface RemovedLayout {
  layout: MasterPage
  elements: Record<string, number[]>
  /** the part, and the parts it used */
  bundle: SlideBundle
}

export interface ImportOptions {
  /** document name, usually the file name without its extension */
  name?: string
  /** EMF, WMF and TIFF → a data URL the browser can draw; without it they import as empty frames */
  rasterize?: (bytes: Uint8Array, ext: string) => Promise<string | null>
  /** font metrics for text layout (vertical anchors); heuristic metrics without it */
  metrics?: FontMetricsProvider
  /**
   * Decodes the embedded fonts as stored (`decodeEmbeddedFonts`), for example in a
   * worker: a large compressed font takes seconds. Without it they decode here.
   */
  decodeFonts?: (files: EmbeddedFont[]) => Promise<EmbeddedFont[]>
  /** hears each slide imported, `n` of `count`; the page is given back after each one */
  progress?: (n: number, count: number) => void
  /** hears each slide parsed, before the first is imported */
  parsed?: () => void
}

export const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  webp: 'image/webp',
  svg: 'image/svg+xml',
}

export const RASTERIZE = new Set(['emf', 'wmf', 'emz', 'wmz', 'tif', 'tiff'])

/** a data URL of a picture the browser cannot draw: its extension */
export const RASTER_URL = /^data:image\/(?:x-)?(emf|wmf|emz|wmz|tiff?);base64,/

export const extOf = (path: string) => path.split('.').pop()!.toLowerCase()

/** engine colours are `#RRGGBB(AA)`; artboard documents write lower case */
export const css = (color: string | undefined, fallback = '#000000') =>
  (color ?? fallback).toLowerCase()

export const round = (n: number) => Math.round(n * 100) / 100

/** PowerPoint's date and time field types (datetime1–datetime13) */
export const DATE_FIELD_TYPE = /^datetime(?:[1-9]|1[0-3])$/

export const ARROW_CAPS: Record<ArrowEndRender['type'], LineCap> = {
  arrow: 'arrow',
  triangle: 'triangle',
  stealth: 'stealth',
  oval: 'circle',
  diamond: 'diamond',
}

export interface SlideContext {
  index: number
  /** engine elements by id, including group children, decorations and table cells */
  byId: Map<string, SlideElement>
  pageIds: string[]
  report: Map<string, ImportReportItem>
  /** Pictures to rasterize once every slide and master page exists. */
  pictures: ImportPicture[]
  /** imported elements by their pptx shape id, for animations */
  bySpid: Map<number, CanvasElement>
  /** the shapes whose paragraphs have effects of their own */
  byParagraph?: Set<number>
  /** the source's `effects`, for a slide's own */
  effects?: FileEffects
  /** the children of a slide's groups by element id: their shape id in the group */
  childSpids?: Map<string, number>
  /** element links by engine element id, including group children */
  links: Map<string, LinkTarget>
  media: Map<string, Uint8Array>
  /** the chartex part a chart frame points at, as text */
  chartExXml?: (el: SlideElement) => string | null
  /** a PowerPoint 365 3D model block as the 3D model element over its frame (scene3d-embed.md, Files) */
  model3d?: (
    el: SlideElement,
  ) =>
    | ((
        box: { x: number; y: number; width: number; height: number },
        poster: string | undefined,
      ) => CanvasElement)
    | null
  theme?: DocTheme
  /** the deck's theme accents, for charts drawn here */
  palette?: string[]
  /** Theme and custom definitions for this slide's tables. */
  tableStyles: TableStyleContext
  /** the page size in px */
  size: { width: number; height: number }
  /** shapes marked as empty picture frames, by engine element id: their marker */
  frames?: Map<string, string>
  /** the slide's tag part of a relationship, where a diagram's outline is (./diagram-outline) */
  tagPart?: (rel: string) => string | null | undefined
  /** the shapes, by engine element id, that are a diagram's nodes: with a text even when empty */
  nodes?: Set<string>
  /** connectors glued to shapes, resolved once the slide's elements exist */
  glue?: Array<{ line: LineElement; connection: NonNullable<PptxText['connection']> }>
}

export function indexElements(els: SlideElement[] | undefined, into: Map<string, SlideElement>) {
  for (const el of els ?? []) {
    into.set(el.id, el)
    if (el.type === 'group') indexElements(el.children, into)
    if (el.type === 'passthrough') indexElements(el.previewShapes, into)
  }
}

/** the shapes of these top-level elements, group children included, marked as empty
 * picture frames (docs/spec/pptx-mapping.md, Empty picture frames) */
export function indexFrames(els: SlideElement[] | undefined, into: Map<string, string>) {
  for (const top of els ?? []) {
    const markers = frameMarkers(top.anchor?.originalXml ?? '')
    if (!markers.size) continue
    const visit = (el: SlideElement) => {
      const spid = elementSpid(el)
      const marker = spid != null ? markers.get(spid) : undefined
      if (marker && el.type !== 'group') into.set(el.id, marker)
      if (el.type === 'group') el.children.forEach(visit)
    }
    visit(top)
  }
}

export function placed(el: CanvasElement, node: RenderNode): CanvasElement {
  el.rotation = round(node.box.rotationDeg)
  return el
}
