// SPDX-License-Identifier: Apache-2.0
// Photos put into a document (docs/spec/photo-film.md): pages, and in a video scenes cut on the
// beat of its music. Pure: the Uploads panel, the assistant, the CLI and MCP make the same.
import type { ArtboardDocument, AudioClip, Page } from '../types'
import { isEmptyPage } from '../utils/empty-page'
import { createPage } from '../utils/factory'
import { beatGrid, beatsToMs, msToBeats } from '../video/beats'
import { fitClip } from '../video/clips'
import { isVideo, VIDEO_MAX, videoLength } from '../video/model'
import { LOOK, textTime } from '../video/reading'
import { photoColours, photoPages, type Photo, type PhotoPage } from './layout'

/** the most photos one call takes */
export const MOST_PHOTOS = 200
/** ms: how long a photo stays when the music leaves the choice, and the shortest it is given */
const STAY = 2400
const LEAST = 1000
const FADE = 1000

export interface PhotoOptions {
  title?: string
  /** beats a photo stays */
  beats?: number
  /**
   * a video's music, `duration` its whole length: new, or a clip of the document (by id) with
   * more known of it. Without it the video's last Music clip.
   */
  music?: AudioClip
}

/** the pages made, and the tempo the film is cut to, none without a beat */
export interface PhotosAdded {
  pages: string[]
  bpm?: number
}

/** the music a film is cut to when none is given: the last Music clip */
export const musicOf = (doc: Pick<ArtboardDocument, 'audio'>): AudioClip | undefined =>
  doc.audio?.filter((c) => c.track === 'music').at(-1)

/** the clip as long as its source plays, with the tempo heard in it where it has none */
export function heardClip(
  clip: AudioClip,
  heard: { duration: number } & Pick<AudioClip, 'bpm' | 'beatsPerBar' | 'pieceStart'>,
): AudioClip {
  const { duration, bpm, beatsPerBar, pieceStart } = heard
  return {
    ...clip,
    ...(clip.bpm === undefined && bpm !== undefined ? { bpm, beatsPerBar, pieceStart } : {}),
    duration: Math.round((duration - (clip.offset ?? 0)) / (clip.rate ?? 1)),
  }
}

/** adds the photos to `doc` (changed in place); throws when a video would be over 30 minutes */
export function addPhotos(
  doc: ArtboardDocument,
  photos: readonly Photo[],
  { title, beats, music }: PhotoOptions = {},
): PhotosAdded {
  const { ground, ink } = photoColours(photos)
  const laid = photoPages(photos, { width: doc.width, height: doc.height }, ink, title)
  const pages = laid.map(({ elements }): Page => ({ ...createPage(ground), elements }))
  const before = doc.pages.length === 1 && isEmptyPage(doc, doc.pages[0]!) ? [] : doc.pages
  const added = { pages: pages.map((p) => p.id) }
  if (!isVideo(doc)) {
    doc.pages = [...before, ...pages]
    return added
  }

  const start = videoLength({ pages: before })
  const clips = doc.audio ?? []
  const clip = !music
    ? musicOf(doc)
    : clips.some((c) => c.id === music.id)
      ? music
      : { ...music, start }
  const audio = [...clips.filter((c) => c.id !== clip?.id), ...(clip ? [clip] : [])]
  const found = beatGrid({ audio: clip ? [clip] : [] })
  const grid = found ?? { bpm: 100, beat: STAY / 4, beatsPerBar: 4, origin: start }

  /** steps of a scene: its photos and its title take their time, the last one lingers */
  const steps = (page: PhotoPage, i: number, step: number) =>
    Math.max(
      page.photos.length > 1 ? 2 : 1,
      // each photo of the page comes on a beat of its own
      Math.ceil(page.photos.length / step),
      title && i === 0 ? Math.ceil((LOOK + textTime(title)) / (step * grid.beat)) : 1,
    ) + (i === laid.length - 1 ? 1 : 0)
  const length = (step: number) =>
    laid.reduce((ms, page, i) => ms + steps(page, i, step) * step * grid.beat, 0)
  const off = (step: number) => Math.abs(Math.log((step * grid.beat) / STAY))
  const bar = grid.beatsPerBar
  const choice = [bar / 2, bar, 2 * bar, 4 * bar]
    .filter((s) => Number.isInteger(s) && s * grid.beat >= LEAST)
    .sort((a, b) => off(a) - off(b))
  // how much more there is of a clip that was cut is not known
  const room = music && clip ? clip.start + clip.duration - start : Infinity
  const step = beats ?? choice.find((s) => length(s) <= room) ?? Math.min(...choice, 4 * bar)

  let at = start
  pages.forEach((page, i) => {
    const from = msToBeats(grid, at)
    // up from where the film's start or an older scene's end lies between two steps
    const to = step * (Math.ceil(from / step - 0.01) + steps(laid[i]!, i, step))
    const end = Math.round(beatsToMs(grid, to))
    page.advanceAfter = end - at
    laid[i]!.photos.forEach((photo, k) => {
      if (!k) return
      const on = beatsToMs(grid, Math.ceil(from - 0.01) + k * Math.max(1, Math.floor(step / 2)))
      photo.time = { start: Math.round(on) - at }
    })
    move(page, laid[i]!, i)
    at = end
  })
  if (at > VIDEO_MAX) throw new Error('the video would be over 30 minutes long')
  doc.pages = [...before, ...pages]
  if (clip) doc.audio = audio.map((c) => (c === clip ? endWith(clip, at) : c))
  return { ...added, ...(found ? { bpm: found.bpm } : {}) }
}

/** the scene's one slow move: into the photo, or the camera drawing back */
function move(page: Page, { photos, focus, full }: PhotoPage, i: number): void {
  const duration = page.advanceAfter!
  // never the camera on the first scene: a title stands still
  if (i === 0 || (full && i % 2 === 0))
    // half of the loop's period is its way in
    photos[0]!.animation = {
      effect: 'ken-burns',
      trigger: 'loop',
      duration: duration * 2,
      delay: 0,
      order: 0,
      params: { scale: 1.08, ...focus },
    }
  else page.camera = { move: i % 2 ? 'pull-out' : 'push-in', amount: 0.05, duration }
}

/** the music up to the film's end, faded there; a shorter piece again */
function endWith(clip: AudioClip, end: number): AudioClip {
  const room = end - clip.start
  if (room <= 0) return clip
  return fitClip({
    ...clip,
    duration: room,
    fadeOut: Math.max(clip.fadeOut ?? 0, Math.min(FADE, room / 2)),
    ...(clip.duration < room ? { loop: true } : {}),
  })
}
