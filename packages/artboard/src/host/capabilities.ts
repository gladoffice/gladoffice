// SPDX-License-Identifier: Apache-2.0
/**
 * What the design editor reaches in other packages (docs/spec/architecture.md, Artboard
 * capabilities): the template library, PowerPoint import and export, the SVG editor's
 * samples, artwork sampler and asset picker, and the image editor. Those packages
 * depend on this one, so this one never imports them, not even their types: the host
 * (the composition root of each realm) registers a lazy loader for each, a literal
 * `import()`, before it mounts or renders anything; the getters below call it on use, so
 * each module loads at the same moment as before. The interfaces are the parts this
 * package uses; the host's loaders are type-checked against them.
 */
import type { TemplateLibrary } from './catalog-types'
import type { EffectContext, MotionEffect } from '../animation/registry'
import type { SavedPptx } from '../pptx/pptxSaver'
import type {
  ArtboardDocument,
  ChartElement,
  ElementAnimation,
  MediaElement,
  TalkCameraLook,
} from '../types'

/** `@gladoffice/templates` */
export interface TemplatesModule {
  templateLibrary: TemplateLibrary
}

/** A picture as PowerPoint gets it. */
export type PptxPicture = { bytes: Uint8Array; ext: string } | null
export type PptxLoadImage = (src: string) => Promise<PptxPicture>

/** A face a deck carries: a single-face sfnt and the deck's name and style for it. */
export interface PptxEmbeddedFont {
  family: string
  bold: boolean
  italic: boolean
  bytes: Uint8Array
}

/** The file a deck was opened from, what each page came from, and the deck as loaded. */
export interface PptxBase {
  bytes: Uint8Array
  /** opaque here: pptx-artboard's `PptxSource` */
  source: unknown
  snapshot: ArtboardDocument
}

/** what an element in a PowerPoint file is there without, as the CLI names it */
type PptxLeftOut = 'Lock' | 'Weight' | 'Width' | 'Axes' | 'Embed'

/** A slide of a recorded talk, for PowerPoint: times in ms on the slide's clock, places as shares of it. */
export interface SlideNarration {
  slide: number
  /** when the slide goes on by itself */
  advance: number
  /** an M4A, from the slide's start */
  voice?: { bytes: Uint8Array; duration: number }
  /** the camera's picture, MP4s without sound */
  pictures: {
    bytes: Uint8Array
    /** a JPEG */
    poster?: Uint8Array
    at: number
    duration: number
    box: { x: number; y: number; width: number; height: number }
    /** what is cut off at each side, as a share of the picture */
    crop: { x: number; y: number }
    shape: NonNullable<TalkCameraLook['shape']>
  }[]
  /** the laser's trails: [ms, x, y] */
  laser: [at: number, x: number, y: number][][]
}

/** `@gladoffice/pptx-artboard` */
export interface PptxModule {
  exportPptx(
    doc: ArtboardDocument,
    options?: { loadImage?: PptxLoadImage },
  ): Promise<{ bytes: Uint8Array; notice: unknown[] }>
  /** what a notice says: the elements left out by slide and kind, the effects played
   * otherwise, the slides whose SmartArt is written as shapes */
  exportLosses(notice: readonly unknown[]): {
    lost: { slide: number; kind: string }[]
    effects: string[]
    smartArtAsShapes: number[]
    workbooks: number
    pictures: number
    scaled: boolean
    leftOut: PptxLeftOut[]
    settings: string[]
  }
  /** the saves of one open deck, each onto the file as it was opened */
  saverOnto(
    base: PptxBase,
  ): (
    doc: ArtboardDocument,
    options: { loadImage?: PptxLoadImage; copied?: ReadonlyMap<string, string> },
  ) => Promise<SavedPptx>
  writeNarration(bytes: Uint8Array, talk: readonly SlideNarration[]): Promise<Uint8Array>
}

/**
 * `@gladoffice/pptx-artboard/open`: what opening a .pptx needs on the page, without the
 * importer and exporter that `pptx()` loads
 */
export interface PptxOpenModule {
  /** starts the import worker the next `importPptxOffThread` uses, while the editor boots */
  warmPptxImport(): void
  importPptxOffThread(
    bytes: Uint8Array,
    options?: {
      name?: string
      progress?: (n: number, count: number) => void
      signal?: AbortSignal
    },
  ): Promise<{
    doc: ArtboardDocument
    report: {
      compat: { code: string; slide: number }[]
      items: { code: string; severity: 'info' | 'approx' | 'lost'; slide: number; count: number }[]
    }
    source: { living?: Record<string, MediaElement> }
    fonts: PptxEmbeddedFont[]
  }>
  /** the worker that saves a deck onto its .pptx; null where there are no workers */
  createPptxSaveWorker(): Worker | null
  /** a `data:` picture's bytes, for the save worker and an export */
  loadDataUrl: PptxLoadImage
}

/** `@gladoffice/pptx-artboard/embedded-fonts` */
export interface PptxEmbeddedFontsModule {
  decodeEmbeddedFonts(files: PptxEmbeddedFont[]): PptxEmbeddedFont[]
}

/** `@gladoffice/pptx-artboard/chart` */
export interface PptxChartModule {
  chartToSvg(
    data: ChartElement['chart'],
    width: number,
    height: number,
    metrics?: undefined,
    /** the element's, which hold an imported chart's look in its file */
    extensions?: ChartElement['extensions'],
  ): string
}

/** `@gladoffice/pptx-artboard/preset-player` */
export interface PptxPlayerModule {
  /** the frames of an animation's PowerPoint preset; undefined once it was changed */
  presetMotion(
    a: { effect: string } & Partial<Pick<ElementAnimation, 'pptxPreset' | 'params' | 'duration'>>,
  ):
    | (Required<Pick<MotionEffect, 'keyframes'>> &
        Pick<MotionEffect, 'members' | 'runtime'> & {
          /** ms it plays on an element with this text: letter by letter, longer than its duration */
          lasts(text: string | undefined): number
          holds(ctx: EffectContext): boolean
          /** false for an element without the colour it changes: its own effect plays */
          plays(ctx: EffectContext): boolean
        })
    | undefined
}

/** One SVG asset as a picker shows it: names and tags in the reader's language. */
export interface SvgAsset {
  id: string
  name: string
  tags: string[]
  width: number
  height: number
  animated: boolean
  /** the `.svg` file; a library asset's bundle with `#<id>` (fetchSvgAsset reads it) */
  url: string
  /** a library asset's style (svg-asset-library.md, 4) */
  style?: string
  /** its category, the picker's (gallery-frame.md, The SVG assets picker) */
  category?: string
  /** a library asset's pack (svg-asset-library.md, 13 Provenance), when the build knows it */
  pack?: string
  /** a library asset's rig and view, which name its rig's motions (svg-asset-library.md, 10) */
  rig?: string
  view?: string
  /** a `parts` asset's own ready motions */
  motions?: string[]
  /** a library asset (not a sample) */
  library?: boolean
  /** a library asset's English name, when its name is another language's */
  english?: string
}

/** `@gladoffice/svg/samples` */
export interface SvgSamplesModule {
  loadSvgAssets(lang?: string): Promise<SvgAsset[]>
  searchSvgAssets(
    assets: readonly SvgAsset[],
    query: string,
    positions?: readonly (readonly string[])[],
    /** the reader's language, for the query's function words */
    lang?: string,
  ): SvgAsset[]
  /** builds, in slices, the names index `searchSvgAssets` orders the list by */
  prepareSvgNames(assets: readonly SvgAsset[]): Promise<void>
  /** the library asset `id` for `fetchSvgAsset`, with its own motions, without the index */
  svgLibraryAsset(
    id: string,
  ): (Pick<SvgAsset, 'id' | 'name' | 'url'> & { motions: string[] }) | null
  fetchSvgAsset(
    asset: Pick<SvgAsset, 'id' | 'name' | 'url'>,
    fetcher?: typeof fetch,
  ): Promise<{ name: string; bytes: Uint8Array }>
}

/** An animated SVG editor picture's clock. */
export interface ArtworkClock {
  /** One pass of the animation, in milliseconds. */
  duration: number
  /** true repeats the moment every `duration`; false holds the last frame */
  loop: boolean
  /** The still SVG of the drawing at `ms` on the artwork's own clock. */
  frameAt(ms: number): string
}

/** `@gladoffice/svg/artwork` */
export interface SvgArtworkModule {
  artworkClock(svgText: string): ArtworkClock | null
  lottieToSvg(json: unknown): { svg: string; warnings: string[] }
}

/** `@gladoffice/image-editor` */
export interface ImageEditorModule {
  openImageEditor(options: {
    src: string | Blob
    lang: () => string
    signal?: AbortSignal
    target?: HTMLElement
    openInTab?: string
    selection?: boolean
  }): Promise<{
    blob: Blob
    width: number
    height: number
    newTab?: boolean
    unsaved?: boolean
    selection?: Uint8Array | null
    same?: boolean
  } | null>
  /**
   * the one-click cut-out without a dialog (the AI's removeBackground): the picture with its
   * background transparent as a PNG, and the share now transparent; null when the model
   * finds no background
   */
  removePictureBackground(src: string | Blob): Promise<{ blob: Blob; transparent: number } | null>
  /** Smart Upscale & Enhance's dialog and job; null when closed or stopped */
  upscalePicture(options: {
    src: string | Blob
    lang: () => string
    signal?: AbortSignal
    onProgress(text: string): void
  }): Promise<{ blob: Blob } | { failed: string } | null>
  /** an animated PNG, GIF or WebP's whole frames; null for a still picture */
  pictureFrames(src: string): Promise<PictureFrames | null>
}

/** An animated picture's frames, each the whole picture, as the image editor reads them. */
export interface PictureFrames {
  /** 0: forever */
  plays: number
  frames: {
    pixels: { width: number; height: number; data: Uint8ClampedArray }
    /** ms */
    delay: number
  }[]
}

/** Each capability's loader: a literal `import()` in the host, so bundlers keep it lazy. */
export interface ArtboardCapabilities {
  templates: () => Promise<TemplatesModule>
  pptx: () => Promise<PptxModule>
  pptxOpen: () => Promise<PptxOpenModule>
  pptxEmbeddedFonts: () => Promise<PptxEmbeddedFontsModule>
  pptxChart: () => Promise<PptxChartModule>
  pptxPlayer: () => Promise<PptxPlayerModule>
  svgSamples: () => Promise<SvgSamplesModule>
  svgArtwork: () => Promise<SvgArtworkModule>
  imageEditor: () => Promise<ImageEditorModule>
}

const registered: Partial<ArtboardCapabilities> = {}

/**
 * The host's loaders, before it mounts or renders anything. A host that never reaches a
 * capability may leave it out (the CLI's page renderer registers only the chart); a
 * later call adds to or replaces the earlier ones.
 */
export function registerArtboardCapabilities(capabilities: Partial<ArtboardCapabilities>): void {
  Object.assign(registered, capabilities)
}

function load<K extends keyof ArtboardCapabilities>(name: K): ReturnType<ArtboardCapabilities[K]> {
  const loader = registered[name]
  if (!loader)
    return Promise.reject(
      new Error(
        `The artboard capability "${name}" is not registered: the host calls registerArtboardCapabilities() before mounting (docs/spec/architecture.md, Artboard capabilities).`,
      ),
    ) as ReturnType<ArtboardCapabilities[K]>
  return loader() as ReturnType<ArtboardCapabilities[K]>
}

export const templates = (): Promise<TemplatesModule> => load('templates')
export const pptx = (): Promise<PptxModule> => load('pptx')
export const pptxOpen = (): Promise<PptxOpenModule> => load('pptxOpen')
export const pptxEmbeddedFonts = (): Promise<PptxEmbeddedFontsModule> => load('pptxEmbeddedFonts')
export const pptxChart = (): Promise<PptxChartModule> => load('pptxChart')
export const pptxPlayer = (): Promise<PptxPlayerModule> => load('pptxPlayer')
export const svgSamples = (): Promise<SvgSamplesModule> => load('svgSamples')
export const svgArtwork = (): Promise<SvgArtworkModule> => load('svgArtwork')
export const imageEditor = (): Promise<ImageEditorModule> => load('imageEditor')
