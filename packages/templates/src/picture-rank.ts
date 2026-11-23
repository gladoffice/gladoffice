// SPDX-License-Identifier: MIT
// Ranking library pictures for a picture slot in a chosen style (docs/spec/stylepick.md,
// Picture library; docs/spec/editors.md, Library pictures). Pure, no DOM: the picture
// library module runs it on the browser index, the tests on lists.
import { pictureFitsSlot, STYLE_PICTURE_NAME_RE } from '../scripts/picture-library.mjs'
import type { TextSide } from '../scripts/picture-measure.mjs'

/** One picture of the browser index. */
export interface PictureEntry {
  name: string
  /** catalogue style ids */
  styles: string[]
  /** width / height */
  aspect: number
  textSide: TextSide
  subject?: string
  cutout: boolean
  flags: string[]
  /** it has a 600×400 thumbnail */
  thumb: boolean
}

/** Where the text on a slot sits. */
export type SlotText = 'left' | 'right' | 'top' | 'bottom' | 'center'

/** A picture slot as the ranking sees it. */
export interface RankSlot {
  width: number
  height: number
  /** the name of the picture it shows now */
  picture?: string
  /**
   * that picture's index entry: only a slot with one is filled (its subject and cut-out
   * decide; a picture has the same subject as itself)
   */
  own?: PictureEntry
  text?: SlotText
  /** it covers at least 80 % of its page */
  fullBleed?: boolean
}

export interface RankOptions {
  /** the chosen style */
  style: string
  /** deterministic order among equals: the template's or document's id */
  seed: string
  /** styles like the chosen one, most similar first (stylepick's `similar`) */
  similar?: readonly string[]
  /** subjects like a subject (the subject list's `similarSubjects`); none until it lands */
  similarSubjects?: (subject: string) => readonly string[]
  /** pictures the document already shows */
  exclude?: ReadonlySet<string>
}

/** cover-cropping into the slot keeps at least this share of a picture, or it does not fit */
const MIN_KEPT = 0.6

/** 32-bit FNV-1a of a string */
function fnv(text: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash
}

/** the share of a picture of `aspect` a cover crop into `slot` keeps */
function keptShare(aspect: number, slot: { width: number; height: number }): number {
  const ratio = aspect / (slot.width / slot.height)
  return ratio > 1 ? 1 / ratio : ratio
}

/**
 * Subjects a full-bleed slot takes as its own (editors.md, Library pictures): wide
 * views, nature but flowers, streets and buildings, landmarks, journeys, the outdoors.
 */
const LANDSCAPE_SUBJECTS: ReadonlySet<string> = new Set([
  'nature/mountains-water',
  'nature/forest-plants',
  'nature/sky-weather',
  'nature/sea-coast',
  'nature/countryside',
  'city/street',
  'city/buildings',
  'travel/landmarks',
  'travel/journeys',
  'sport/outdoors',
])

/** what ranking a slot needs, computed once per slot */
interface SlotContext {
  slot: RankSlot
  options: RankOptions
  subject?: string
  similarSubjects: ReadonlySet<string>
  similarAt: ReadonlyMap<string, number>
}

function slotContext(slot: RankSlot, options: RankOptions): SlotContext {
  const subject = slot.own?.subject
  return {
    slot,
    options,
    ...(subject ? { subject } : {}),
    similarSubjects: new Set(subject ? (options.similarSubjects?.(subject) ?? []) : []),
    similarAt: new Map((options.similar ?? []).map((id, i) => [id, i])),
  }
}

/** whether a picture is the scene of `style` (`[img<N>-]<style>--scene.webp`, on any picture site) */
function isStyleScene(name: string, style: string): boolean {
  const match = STYLE_PICTURE_NAME_RE.exec(name)
  return match?.[1] === style && match[2] === 'scene'
}

/** the tier (1 best … 5) of a picture for a slot, 0 when it may not fill it */
function tierOf(entry: PictureEntry, c: SlotContext): number {
  const { slot, options } = c
  if (!pictureFitsSlot(entry, slot)) return 0
  if (slot.own && entry.cutout !== slot.own.cutout) return 0
  const sameStyle = entry.styles.includes(options.style)
  const similarStyle = entry.styles.some((id) => c.similarAt.has(id))
  const sameSubject =
    entry.name === slot.own?.name ||
    (!!c.subject && entry.subject === c.subject) ||
    (!!slot.fullBleed && !!entry.subject && LANDSCAPE_SUBJECTS.has(entry.subject))
  const similarSubject = !!entry.subject && c.similarSubjects.has(entry.subject)
  if (sameSubject && sameStyle) return 1
  if (sameSubject && similarStyle) return 2
  if (similarSubject && sameStyle) return 3
  if (sameStyle) return 4
  return 5
}

/** The tier of a picture for a slot (1 best … 5), or 0 when it may not fill the slot. */
export function pictureTier(entry: PictureEntry, slot: RankSlot, options: RankOptions): number {
  return tierOf(entry, slotContext(slot, options))
}

/** a picture's sort key for a slot (smaller first), or null when it may not fill it */
function keyOf(
  entry: PictureEntry,
  c: SlotContext,
  exclude?: ReadonlySet<string>,
): number[] | null {
  if (exclude?.has(entry.name)) return null
  const tier = tierOf(entry, c)
  if (!tier) return null
  const { slot } = c
  const kept = keptShare(entry.aspect, slot)
  const textFits = !slot.text || entry.textSide === slot.text || entry.textSide === 'any'
  const misfits = (kept >= MIN_KEPT ? 0 : 1) + (textFits ? 0 : 1)
  // the last tier: the slot's own picture, then its subject, then a similar subject
  const subjectOrder =
    tier !== 5
      ? 0
      : entry.name === slot.own?.name
        ? 0
        : c.subject && entry.subject === c.subject
          ? 1
          : entry.subject && c.similarSubjects.has(entry.subject)
            ? 2
            : 3
  let styleOrder = 0
  if (tier === 2 || tier === 5) {
    styleOrder = Infinity
    for (const id of entry.styles)
      styleOrder = Math.min(styleOrder, c.similarAt.get(id) ?? Infinity)
  }
  return [
    // a full-bleed slot takes the style's own scene first, then, within a tier, landscapes
    slot.fullBleed && isStyleScene(entry.name, c.options.style) ? 0 : 1,
    tier,
    slot.fullBleed && entry.subject && LANDSCAPE_SUBJECTS.has(entry.subject) ? 0 : 1,
    misfits,
    subjectOrder,
    -Math.floor(kept * 10),
    styleOrder,
    fnv(`${c.options.seed}\u0000${entry.name}`),
  ]
}

function compare(
  a: { entry: PictureEntry; key: number[] },
  b: { entry: PictureEntry; key: number[] },
) {
  for (let i = 0; i < a.key.length; i++) if (a.key[i] !== b.key[i]) return a.key[i]! - b.key[i]!
  return a.entry.name < b.entry.name ? -1 : a.entry.name > b.entry.name ? 1 : 0
}

/**
 * Pictures for a slot, best first (editors.md, Library pictures › Ranking): a
 * full-bleed slot's style scene first, then by tier (a full-bleed slot's landscapes first
 * within it); within a tier the ones whose aspect
 * and text side fit first, then the share a cover crop keeps (in tenths), then for the
 * similar-style tiers the nearest style in `similar` (the last tier first puts the slot's
 * own picture, then its subject, then similar subjects), then a hash of seed and name.
 */
export function rankPictures(
  slot: RankSlot,
  entries: Iterable<PictureEntry>,
  options: RankOptions,
): PictureEntry[] {
  const c = slotContext(slot, options)
  const keyed: { entry: PictureEntry; key: number[] }[] = []
  for (const entry of entries) {
    const key = keyOf(entry, c, options.exclude)
    if (key) keyed.push({ entry, key })
  }
  return keyed.sort(compare).map(({ entry }) => entry)
}

/** the first picture `rankPictures` would give, found in one pass */
function bestPicture(
  c: SlotContext,
  entries: readonly PictureEntry[],
  exclude?: ReadonlySet<string>,
): PictureEntry | undefined {
  let best: { entry: PictureEntry; key: number[] } | undefined
  for (const entry of entries) {
    const key = keyOf(entry, c, exclude)
    if (key && (!best || compare({ entry, key }, best) < 0)) best = { entry, key }
  }
  return best?.entry
}

/** A picture chosen for a slot; `reused` when the document shows it already. */
interface ChosenPicture {
  entry: PictureEntry
  reused: boolean
}

/**
 * One picture per slot (null: the slot keeps its own). Slots without a library picture of
 * their own are kept and their pictures excluded; the others are filled largest first
 * (ties in their order), each taking its best picture not yet used, or, when every
 * candidate is taken, its best one again (`reused`).
 */
export function choosePictures(
  slots: RankSlot[],
  entries: readonly PictureEntry[],
  options: RankOptions,
): (ChosenPicture | null)[] {
  const used = new Set(options.exclude ?? [])
  for (const slot of slots) if (!slot.own && slot.picture) used.add(slot.picture)
  const out: (ChosenPicture | null)[] = slots.map(() => null)
  const order = slots
    .map((slot, index) => ({ slot, index }))
    .filter(({ slot }) => !!slot.own)
    .sort(
      (a, b) => b.slot.width * b.slot.height - a.slot.width * a.slot.height || a.index - b.index,
    )
  for (const { slot, index } of order) {
    const c = slotContext(slot, options)
    let entry = bestPicture(c, entries, used)
    let reused = false
    if (!entry) {
      entry = bestPicture(c, entries)
      reused = !!entry
    }
    if (!entry) continue
    out[index] = { entry, reused }
    used.add(entry.name)
  }
  return out
}
