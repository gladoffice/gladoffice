// SPDX-License-Identifier: MIT
// Ranking library pictures for a picture slot in a chosen style (docs/spec/stylepick.md,
// Picture library; docs/spec/editors.md, Pictures for a style). Pure, no DOM: the picture
// library module runs it on the browser index, the tests on lists.
import { pictureFitsSlot } from '../scripts/picture-library.mjs'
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
export const MIN_KEPT = 0.6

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
export function keptShare(aspect: number, slot: { width: number; height: number }): number {
  const ratio = aspect / (slot.width / slot.height)
  return ratio > 1 ? 1 / ratio : ratio
}

/** The tier of a picture for a slot (1 best … 5), or 0 when it may not fill the slot. */
export function pictureTier(entry: PictureEntry, slot: RankSlot, options: RankOptions): number {
  if (!pictureFitsSlot(entry, slot)) return 0
  if (slot.own && entry.cutout !== slot.own.cutout) return 0
  const sameStyle = entry.styles.includes(options.style)
  const similarStyle = entry.styles.some((id) => options.similar?.includes(id))
  const subject = slot.own?.subject
  const sameSubject = entry.name === slot.own?.name || (!!subject && entry.subject === subject)
  const similarSubject =
    !!subject && !!entry.subject && !!options.similarSubjects?.(subject).includes(entry.subject)
  if (sameSubject && sameStyle) return 1
  if (sameSubject && similarStyle) return 2
  if (similarSubject && sameStyle) return 3
  if (sameStyle) return 4
  return 5
}

/**
 * Pictures for a slot, best first (editors.md, Pictures for a style › Ranking): by tier;
 * within a tier the ones whose aspect and text side fit first, then the share a cover crop
 * keeps (in tenths), then for the similar-style tiers the nearest style in `similar` (the
 * last tier first puts the slot's own picture, then its subject, then similar subjects),
 * then a hash of seed and name.
 */
export function rankPictures(
  slot: RankSlot,
  entries: Iterable<PictureEntry>,
  options: RankOptions,
): PictureEntry[] {
  const subject = slot.own?.subject
  const nearest = (entry: PictureEntry) => {
    let best = Infinity
    for (const id of entry.styles) {
      const at = options.similar?.indexOf(id) ?? -1
      if (at >= 0 && at < best) best = at
    }
    return best
  }
  const keyed: { entry: PictureEntry; key: number[] }[] = []
  for (const entry of entries) {
    if (options.exclude?.has(entry.name)) continue
    const tier = pictureTier(entry, slot, options)
    if (!tier) continue
    const kept = keptShare(entry.aspect, slot)
    const textFits = !slot.text || entry.textSide === slot.text || entry.textSide === 'any'
    const misfits = (kept >= MIN_KEPT ? 0 : 1) + (textFits ? 0 : 1)
    // the last tier: the slot's own picture, then its subject, then a similar subject
    const subjectOrder =
      tier !== 5
        ? 0
        : entry.name === slot.own?.name
          ? 0
          : subject && entry.subject === subject
            ? 1
            : subject && entry.subject && options.similarSubjects?.(subject).includes(entry.subject)
              ? 2
              : 3
    const styleOrder = tier === 2 || tier === 5 ? nearest(entry) : 0
    keyed.push({
      entry,
      key: [
        tier,
        misfits,
        subjectOrder,
        -Math.floor(kept * 10),
        styleOrder,
        fnv(`${options.seed}\u0000${entry.name}`),
      ],
    })
  }
  keyed.sort((a, b) => {
    for (let i = 0; i < a.key.length; i++) if (a.key[i] !== b.key[i]) return a.key[i]! - b.key[i]!
    return a.entry.name < b.entry.name ? -1 : a.entry.name > b.entry.name ? 1 : 0
  })
  return keyed.map(({ entry }) => entry)
}

/**
 * One picture per slot (null: the slot keeps its own), no picture twice: slots without a
 * library picture of their own are kept and their pictures excluded; the others are
 * filled largest first (ties in their order), each taking its best picture not yet used.
 */
export function choosePictures(
  slots: RankSlot[],
  entries: readonly PictureEntry[],
  options: RankOptions,
): (PictureEntry | null)[] {
  const used = new Set(options.exclude ?? [])
  for (const slot of slots) if (!slot.own && slot.picture) used.add(slot.picture)
  const out: (PictureEntry | null)[] = slots.map(() => null)
  const order = slots
    .map((slot, index) => ({ slot, index }))
    .filter(({ slot }) => !!slot.own)
    .sort(
      (a, b) => b.slot.width * b.slot.height - a.slot.width * a.slot.height || a.index - b.index,
    )
  for (const { slot, index } of order) {
    const best = rankPictures(slot, entries, { ...options, exclude: used })[0]
    if (!best) {
      used.add(slot.own!.name)
      continue
    }
    out[index] = best
    used.add(best.name)
  }
  return out
}
