// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import { didYouMean, OpError } from '@gladoffice/platform/op-catalog'
import type { SttModel } from '@gladoffice/stt'
import { cleanVariation, STRETCH_MAX, STRETCH_MIN } from '../text/axes'
import { firstFamily, isFontFamilyName, isRunHref } from '../text/runs'
import {
  TEXTURE_KINDS,
  type ArtboardDocument,
  type BackgroundImage,
  type CanvasElement,
  type Fill,
  type Page,
} from '../types'
import type { PhotoRead } from '../photos/read'
import type { BrandPlaced, Logo } from '../restyle/brand'
import type { Watched } from '../video/clip-zooms'
import type { CueInput } from '../video/model'
import { textureBase, textureSpec } from '../textures'
import { textureFill } from '../textures/procedural'
import { designScaleOf } from '../utils/pages'
import { relaidOut } from '../store/relaid-out'
import type { GeoData } from '../map/build'
import type { MadeOutlines } from './outline-ops'

/**
 * What the design op modules share (design-ops.ts, arrange-ops.ts, slide-ops.ts): the
 * value schemas and finding pages and elements. DOM-free and Node-free.
 */

/** a thrown value's message: an Error's own, anything else as text */
export const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

export const pageRef = z
  .union([z.number().int().min(0), z.string()])
  .describe('0-based page index or page id')
/** a plain colour, nothing a stylesheet could load (as .glad files take them) */
export const color = z
  .string()
  .regex(/^(#[0-9a-f]{3,8}|rgba?\([\d.,\s%]+\)|[a-z]+)$/i)
  .describe('a CSS color (#rrggbb, rgba(), transparent)')
const gradient = z.object({
  type: z.enum(['linear', 'radial']),
  angle: z.number().describe('degrees, any (0 = to top), linear only'),
  stops: z
    .array(z.object({ color, offset: z.number().describe('0-1 fraction along the axis') }))
    .min(2),
})
export const fill = z
  .union([color, gradient])
  .describe('a CSS color (#rrggbb, rgba(), transparent) or a gradient')
/** a new element's place on the page: page px, the top-left corner */
export const boxFields = {
  x: z.number().optional().describe('page px, any'),
  y: z.number().optional().describe('page px, any'),
  width: z.number().positive().optional().describe('px'),
  height: z.number().positive().optional().describe('px'),
}
/** where a new element goes in its page's stack */
export const stackIndex = z
  .number()
  .int()
  .min(0)
  .optional()
  .describe('0-based stacking index (default: on top)')
export const elementId = z.string().describe('element id from `design read`')
export const elementIds = z.array(elementId).min(1).describe('element ids from `design read`')
/** a font family name, as the file's reader takes it; of a CSS list ("Inter, sans-serif") the first */
export const fontName = z
  .string()
  .transform(firstFamily)
  .refine(isFontFamilyName, 'a font name has 1 to 100 characters and none of " \\ : ; { } < >')

/** a font width and variable axes, checked as a file's are (text/axes.ts) */
export const fontStretch = z.number().min(STRETCH_MIN).max(STRETCH_MAX).describe('%')
export const fontVariation = z
  .record(z.string(), z.number())
  .refine(
    (v) => Object.keys(cleanVariation(v) ?? {}).length === Object.keys(v).length,
    'axis tags of 4 letters or digits (not wght, wdth, ital)',
  )
  .describe('other variable axes by tag, e.g. {"CASL":1}')

const textRun = z
  .object({
    text: z.string(),
    fontFamily: fontName.optional(),
    fontSize: z.number().min(2).max(800).optional().describe('px'),
    fontWeight: z.number().min(1).max(1000).optional().describe('CSS weight units'),
    fontStretch: fontStretch.optional(),
    italic: z.boolean().optional(),
    underline: z.boolean().optional(),
    strike: z.boolean().optional(),
    color: color.optional(),
    letterSpacing: z.number().min(-0.5).max(0.8).optional().describe('em'),
    baseline: z.enum(['none', 'super', 'sub']).optional().describe('superscript or subscript'),
    textTransform: z.enum(['none', 'uppercase', 'lowercase', 'capitalize']).optional(),
    highlight: color.optional().describe('Text Highlight Color behind the run'),
    href: z
      .string()
      .refine(
        isRunHref,
        'page:<page id>, show:first|last|next|previous|last-viewed|end, or a web, mail or phone address',
      )
      .optional()
      .describe('a link on the run: page:<page id>, show:next…, https://…, mailto:, tel:'),
  })
  .strict()
/** a paragraph's own properties (absent: the box's), as the paragraph controls set them */
export const paragraphFields = {
  align: z.enum(['left', 'center', 'right', 'justify']),
  spaceBefore: z.number().min(0).max(2000).describe('px'),
  spaceAfter: z.number().min(0).max(2000).describe('px'),
  level: z.number().int().min(0).max(8).describe('list indent level, 0-8'),
  rtl: z.boolean().describe('right to left (Text direction); absent: left to right'),
}
export const paragraphs = z
  .array(
    z
      .object({
        runs: z.array(textRun),
        align: paragraphFields.align.optional(),
        spaceBefore: paragraphFields.spaceBefore.optional(),
        spaceAfter: paragraphFields.spaceAfter.optional(),
        level: paragraphFields.level.optional(),
        rtl: paragraphFields.rtl.optional(),
        marker: textRun
          .extend({
            // an imported 1 pt marker reads about 1.33 px
            fontSize: z.number().min(0.5).max(800).optional().describe('px'),
            x: z.number().describe('px, any value, as read'),
            indent: z.number().describe('px, any value, as read'),
            width: z.number().describe('px, any value, as read'),
            height: z.number().describe('px, any value, as read'),
            // the pictures paragraphProps keeps (text/runs.ts)
            image: z
              .string()
              .regex(/^data:image\/(png|jpeg|gif);base64,/i)
              .optional(),
            numType: z.string().max(40).optional(),
            startAt: z
              .number()
              .int()
              .min(1)
              .max(32767)
              .optional()
              .describe('the first number, 1-based'),
            soft: z.boolean().optional(),
          })
          .optional()
          .describe('an imported list marker, as design read gives it: send it back unchanged'),
      })
      .strict(),
  )
  .min(1)
  .describe(
    'paragraphs of runs; styles override the text box base style and paragraphs join with \\n',
  )

/** an embedded picture: a data URL, nothing a document could fetch */
const pictureSrc = z
  .string()
  .regex(/^data:image\/(png|jpeg|webp|gif|svg\+xml|bmp);/i)
  .describe(
    'an embedded picture: a data:image/… URL; in the app also "attachment:<index>", a picture the user attached',
  )

/** a picture fill (a shape) or background picture (a page) */
export const picture = z
  .object({
    src: pictureSrc.optional(),
    image: elementId
      .optional()
      .describe('or the id of an image element whose picture to use (it stays where it is)'),
    mode: z
      .enum(['fill', 'stretch', 'tile'])
      .optional()
      .describe('default fill: cover the page or shape, cropping the overflow'),
    transparency: z
      .number()
      .min(0)
      .max(1)
      .optional()
      .describe('0-1 fraction: 0 opaque, 1 fully transparent'),
  })
  .strict()

/** what an op did, as `design apply` reports it */
export interface OpRecord {
  op: string
  id?: string
  /** textToOutlines: what the text is now */
  type?: string
  page?: string
  created?: string
  changed?: number
  ids?: string[]
  /** setFold: each folded page's panels */
  pages?: Record<string, unknown>[]
  /** addAnimation: the new effect's index on its element */
  index?: number
  /** makeRamp: the shades, darkest first */
  colors?: string[]
  /** addAudioClip, setSlideTimeline: the length, ms */
  duration?: number
  /** addPage with duplicate: each original element id with its copy's id */
  copies?: Record<string, string>
  /** cursorPath: ms each press starts on the scene's clock (video-cursor.ts) */
  clicks?: number[]
  /** tableToInfographic: the layout it took */
  layout?: string
  /** best effort: what the op dropped to apply (kf-step-ease.ts) */
  warnings?: string[]
  /** recolorDesign: the text boxes whose font changed (`changed`: the colours moved) */
  fonts?: number
  /** applyBrand: where the logo and the name went */
  brand?: BrandPlaced
  /** writeTexts: the text boxes whose text no longer fits */
  overflow?: string[]
  /** transcribeCaptions: the speech's language (video-transcribe.ts) */
  language?: string
  /** addPhotos: the tempo the film is cut to */
  bpm?: number
}

/** audio a host read for an op before the batch runs (video-ops.ts addAudioClip) */
export interface ResolvedAudio {
  /** audio bytes as a data URL */
  src: string
  name: string
  /** ms; unknown where the host cannot decode it (the CLI measures WAV only) */
  duration?: number
  /** a library piece's tempo (docs/spec/video.md, 3, Beat grid) */
  bpm?: number
  beatsPerBar?: number
  /** addPhotos: puts a sound file's first beat where it is heard (video/heard-beat.ts) */
  pieceStart?: number
  /** a library piece's score as it rendered, a `.gladmusic` data URL (video.md, 1, Score snapshot) */
  score?: string
}

/** what a video's `tts` op asks the host to say (video-speech.ts) */
export interface SpeechRequest {
  text: string
  voice?: string
  speed?: number
  lang?: 'zh' | 'en'
}

/** speech a host made for a `tts` op: mono samples, its length and word times, seconds */
export interface ResolvedSpeech {
  audio: Float32Array
  sampleRate: number
  duration: number
  words: readonly { t0: number; t1: number; text: string }[]
  /** the audio as a WAV file */
  wav: Uint8Array
}

/** what a video's `transcribeCaptions` op asks the host for (video-transcribe.ts) */
export interface TranscribeRequest {
  language?: string
  model?: SttModel
  /** Chinese in traditional characters; absent: the host's choice */
  traditional?: boolean
  /** `speechPlan`'s (export/video/speech-sound.ts); absent: all speech */
  from?: string
}

/** a host's transcript of a video's speech as caption cues, ms on the video's clock */
export interface ResolvedTranscript {
  language: string
  cues: CueInput[]
  /** the captions it replaces: those that show between these times (one clip); absent: all */
  within?: { start: number; end: number }
  /** a smaller model did the work of the larger one asked for (docs/spec/stt.md, 11) */
  smaller?: true
}

/** what a host gives a batch beyond the document: audio it read, by `piece:<id>` or `file:<path>` */
/** an equation drawn by the app (picture-host.ts): a PNG data URL and its size, CSS px */
export interface DrawnEquation {
  src: string
  width: number
  height: number
}

export interface OpContext {
  audio?: ReadonlyMap<string, ResolvedAudio>
  /** speech made for the batch's `tts` ops, by `speechKey` (video-speech.ts) */
  speech?: ReadonlyMap<string, ResolvedSpeech>
  /** the video's speech transcribed for the batch's `transcribeCaptions` ops, by `transcribeKey` */
  transcripts?: ReadonlyMap<string, ResolvedTranscript>
  /** what was seen in the clips the batch's `zoomPath` ops name, by `src` (video-zoom.ts) */
  watched?: ReadonlyMap<string, Watched>
  /**
   * `importDesignMd`, `applyBrand`: the document in a DESIGN.md's design (docs/spec/stylepick.md 8.1), given
   * by a host that has the engine (the CLI); the in-app agent runs the op on its own instead
   */
  designMd?: (doc: ArtboardDocument, markdown: string) => ArtboardDocument
  /** each `applyBrand` logo read by the host, by its `src` */
  logos?: ReadonlyMap<string, Logo>
  /** each `addPhotos` photo read by the host, by its `src` */
  photos?: ReadonlyMap<string, PhotoRead>
  /**
   * the batch runs in best-effort mode: an op drops what it can drop and applies, with a
   * record warning, instead of being refused (a stepped keyframe ease, kf-step-ease.ts)
   */
  bestEffort?: boolean
  /** in the app: each `addEquation`/`setEquation` formula drawn, by its LaTeX (picture-host.ts) */
  equations?: ReadonlyMap<string, DrawnEquation>
  /** each `removeBackground` picture's cut-out by element id and the picture it was cut from,
   * null when the model found no background (picture-host.ts; the CLI's design-cutouts.ts) */
  cutouts?: ReadonlyMap<string, { src: string; transparent: number; from: string } | null>
  /** the shapes made of each `textToOutlines` text, by element id (outline-ops.ts) */
  outlines?: MadeOutlines
  /** the geo pack's data for the batch's map ops (map-context.ts; docs/spec/map-element.md, 5) */
  geo?: GeoData
  /** the length of each video or audio file the batch embeds, ms by data URL, read before it runs (setSceneLength clip) */
  mediaLengths?: ReadonlyMap<string, number>
}

export interface Located {
  el: CanvasElement
  list: CanvasElement[]
  page: Page
}

export function locate(doc: ArtboardDocument, id: string): Located | null {
  const walk = (list: CanvasElement[], page: Page): Located | null => {
    for (const el of list) {
      if (el.id === id) return { el, list, page }
      if (el.type === 'group') {
        const hit = walk(el.children, page)
        if (hit) return hit
      }
    }
    return null
  }
  for (const page of doc.pages) {
    const hit = walk(page.elements, page)
    if (hit) return hit
  }
  return null
}

function allIds(doc: ArtboardDocument): string[] {
  const ids: string[] = []
  const walk = (list: CanvasElement[]) => {
    for (const el of list) {
      ids.push(el.id)
      if (el.type === 'group') walk(el.children)
    }
  }
  doc.pages.forEach((p) => walk(p.elements))
  return ids
}

export function pageIndex(doc: ArtboardDocument, ref: number | string): number {
  const index = typeof ref === 'number' ? ref : doc.pages.findIndex((p) => p.id === ref)
  if (typeof ref === 'number' && (ref < 0 || ref >= doc.pages.length)) {
    throw new OpError(`page ${ref} out of range (0-${doc.pages.length - 1})`, 'out_of_range', {
      valid_range: [0, doc.pages.length - 1],
    })
  }
  if (index < 0) {
    throw new OpError(`no page "${ref}"`, 'target_not_found', {
      available: doc.pages.map((p) => p.id),
    })
  }
  return index
}

function unknownContentMessage(el: Extract<CanvasElement, { type: 'unknown' }>): string {
  return `Cannot edit the content of an element of an unknown type ("${el.originalType}"). Open the file in a newer GladOffice.`
}

/** Picture tools check the target again after loading an asset. */
export function imageTarget(doc: ArtboardDocument, id: string) {
  const hit = locate(doc, id)
  if (hit?.el.type === 'image') return { page: hit.page, el: hit.el }
  return hit?.el.type === 'unknown' ? unknownContentMessage(hit.el) : `no image element "${id}"`
}

export function element(doc: ArtboardDocument, id: string, boxOnly = false): Located {
  const hit = locate(doc, id)
  if (hit?.el.type === 'unknown' && !boxOnly) throw new OpError(unknownContentMessage(hit.el))
  if (hit) return hit
  const ids = allIds(doc)
  const guess = didYouMean(id, ids)
  throw new OpError(`no element "${id}"`, 'target_not_found', {
    available: ids.slice(0, 50),
    ...(guess ? { did_you_mean: guess } : {}),
  })
}

/** every element of a list, at any depth */
function flatten(list: CanvasElement[]): CanvasElement[] {
  return list.flatMap((el) => (el.type === 'group' ? [el, ...flatten(el.children)] : [el]))
}

/**
 * An element an op names by id, with the `page` the op was also given: refused unless
 * the element is on that page, naming where it is and the elements on the given page
 * that look like it (same type, and the same box, name or text: a duplicated page's
 * copies), so a model does not edit page 0 believing it edits a copy.
 */
export function checkOnPage(doc: ArtboardDocument, ref: number | string, id: string) {
  const at = pageIndex(doc, ref)
  const hit = locate(doc, id)
  if (!hit || hit.page === doc.pages[at]) return
  const el = hit.el
  const text = (e: CanvasElement) => (e.type === 'text' ? e.text : undefined)
  const score = (e: CanvasElement) =>
    e.type !== el.type
      ? 0
      : (e.x === el.x && e.y === el.y && e.width === el.width && e.height === el.height ? 2 : 0) +
        (el.name !== undefined && e.name === el.name ? 1 : 0) +
        (text(el) !== undefined && text(e) === text(el) ? 1 : 0)
  const page = flatten(doc.pages[at]!.elements)
  const alike = page
    .map((e) => [e, score(e)] as const)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([e]) => e.id)
  const where = `element "${id}" is on page ${doc.pages.indexOf(hit.page)}, not page ${at}`
  const hint = alike.length
    ? `on page ${at} the element like it is "${alike[0]}"${
        alike.length > 1
          ? ` (others: ${alike
              .slice(1, 5)
              .map((a) => `"${a}"`)
              .join(', ')})`
          : ''
      }`
    : `page ${at} has no element like it (its ids are in available)`
  throw new OpError(
    `${where}; ${hint} (a duplicated page's copies have new ids: see addPage's copies)`,
    'target_not_found',
    {
      available: (alike.length ? alike : page.map((e) => e.id)).slice(0, 50),
      ...(alike.length ? { did_you_mean: alike[0] } : {}),
    },
  )
}

/** Elements that must be on one page, at any depth. Returns that page. */
export function onePage(doc: ArtboardDocument, ids: string[]): Page {
  const pages = ids.map((id) => element(doc, id, true).page)
  if (pages.some((p) => p !== pages[0])) throw new OpError('the elements must be on one page')
  return pages[0]!
}

/**
 * Elements that must be top-level elements of one page (arrange acts on the page's own
 * list; group children move with their group). Returns that page.
 */
export function topLevelPage(doc: ArtboardDocument, ids: string[]): Page {
  const hits = ids.map((id) => element(doc, id, true))
  const page = hits[0]!.page
  for (const [i, hit] of hits.entries()) {
    if (hit.page !== page) throw new OpError('the elements must be on one page')
    if (hit.list !== page.elements)
      throw new OpError(
        `element "${ids[i]}" is inside a group: ungroup it first or use the group's id`,
      )
  }
  return page
}

/** px a `duplicateElement` copy sits right of and below its original by default */
export const DUPLICATE_STEP = 16

/**
 * The page's stored geometry set to its layout at the document's width, in place (a copy or a
 * draft): an op that changes a laid-out page keeps the desktop design its layout's, in the CLI
 * as in the app, whose store relays out again (auto-layout.md, Principles 1).
 */
export function relayIn(doc: ArtboardDocument, page: Page): void {
  const index = doc.pages.indexOf(page)
  if (index < 0) return
  const laid = relaidOut(doc, index)
  if (laid !== doc) doc.pages[index] = laid.pages[index]!
}

/** a procedural texture fill (the colour picker's Texture tab) */
export const texture = z
  .object({
    kind: z.enum(TEXTURE_KINDS),
    seed: z
      .number()
      .int()
      .min(0)
      .max(9999)
      .optional()
      .describe('index 0-9999 of the pattern (Shuffle)'),
    scale: z.number().min(0.25).max(4).optional().describe('× the tile, default 1'),
    contrast: z
      .number()
      .min(0)
      .max(1)
      .optional()
      .describe('0–1: how strongly the marks show, default 0.5'),
    colors: z.tuple([color, color]).optional().describe('Two colors: [marks, ground]'),
    blend: z.enum(['normal', 'multiply', 'overlay']).optional().describe('default multiply'),
    opacity: z.number().min(0).max(1).optional().describe('0–1 over the fill, default 0.6'),
  })
  .strict()
  .describe(`a procedural texture over the fill: ${TEXTURE_KINDS.join(', ')}`)

/** the Texture tab's fill made over `under` (the shape's fill or the page's background) */
export function textureOf(
  doc: ArtboardDocument,
  { kind, ...settings }: z.infer<typeof texture>,
  under: Fill | undefined,
): BackgroundImage {
  return textureFill(textureSpec(kind, textureBase(under), settings), designScaleOf(doc))
}

/** a picture op input as a stored picture: its own data URL or an image element's */
export function pictureOf(doc: ArtboardDocument, input: z.infer<typeof picture>): BackgroundImage {
  if ((input.src === undefined) === (input.image === undefined))
    throw new OpError('give exactly one of src or image')
  let src = input.src
  if (input.image !== undefined) {
    const { el } = element(doc, input.image)
    if (el.type !== 'image' || !el.src)
      throw new OpError(`element "${input.image}" is not an image with a picture`)
    src = el.src
  }
  return {
    src: src!,
    mode: input.mode ?? 'fill',
    ...(input.transparency ? { transparency: input.transparency } : {}),
  }
}
