// SPDX-License-Identifier: Apache-2.0
// Video and audio elements as clips (docs/spec/video.md, 11).
import { describe, expect, it } from 'vitest'
import type { MediaElement, Page } from '../types'
import { createMedia } from '../media/media'
import { readGlad, writeGlad } from '../export/glad-package'
import { planVideo } from '../export/video/plan'
import { planAudio } from '../export/video/audio-plan'
import { createDocument, createPage, createShape } from '../utils/factory'
import { buildTimeline, groupEnd, type Step } from '../animation/timeline'
import { autoplays, clipSettings, sanitizeMediaClip } from './model'
import {
  placeMedia,
  playable,
  sceneCutsClip,
  sourceAt,
  sourceSpan,
  splitClip,
  trimStart,
  withClip,
} from './media-clip'

const clip = (over: Partial<MediaElement> = {}): MediaElement => ({
  ...createMedia({ kind: 'video', src: 'data:video/mp4;base64,AAAA', mimeType: 'video/mp4' }),
  duration: 10_000,
  ...over,
})

describe('media clips', () => {
  it('the source time for a frame follows offset and rate and loops or holds at the end', () => {
    const el = clip({ clip: { offset: 2000, rate: 2 } })
    expect(sourceAt(el, 0)).toEqual({ at: 2000, silent: false })
    expect(sourceAt(el, 1500)).toEqual({ at: 5000, silent: false })
    // past the source's end: held and silent
    expect(sourceAt(el, 5000)).toEqual({ at: 10_000, silent: true })
    // looped: from the source's start again
    expect(sourceAt({ ...el, loop: true }, 5000)).toEqual({ at: 2000, silent: false })
    // a source of unknown length never ends
    expect(sourceAt({ clip: { rate: 0.5 } }, 60_000)).toEqual({ at: 30_000, silent: false })
    expect(playable(el)).toBe(4000)
    // the timeline's extent: the whole source around a clip starting at 1 s
    expect(sourceSpan(el, 1000)).toEqual({ from: 0, to: 5000 })
    expect(sourceSpan({ ...el, loop: true }, 1000)).toBeNull()
    expect(playable({ ...el, loop: true })).toBe(Infinity)
  })

  it('a clip whose end edge stops at the scene end while its source goes on is cut by the scene', () => {
    const el = clip({ clip: { offset: 2000, rate: 2 } }) // plays 4 s
    // stops at the scene's end with 1 s of source left
    expect(sceneCutsClip(el, { start: 1000, end: 4000 }, 4000)).toBe(true)
    // the source ends with the scene, or before the bar's end is reached
    expect(sceneCutsClip(el, { start: 0, end: 4000 }, 4000)).toBe(false)
    // trimmed short of the scene's end: the user's own trim, not the scene
    expect(sceneCutsClip(el, { start: 0, end: 2000 }, 4000)).toBe(false)
    // looped or of unknown length: always more to show
    expect(sceneCutsClip({ ...el, loop: true }, { start: 0, end: 4000 }, 4000)).toBe(true)
    expect(sceneCutsClip({ clip: undefined }, { start: 0, end: 4000 }, 4000)).toBe(true)
  })

  it('a file clip is cleaned and its settings default', () => {
    expect(sanitizeMediaClip({ offset: 1200.4, rate: 9, muted: true, fadeIn: -1, x: 1 })).toEqual({
      offset: 1200.4,
      rate: 4,
      muted: true,
    })
    expect(sanitizeMediaClip({ rate: 1, muted: false })).toBeUndefined()
    expect(sanitizeMediaClip('fast')).toBeUndefined()
    expect(clipSettings({})).toEqual({ offset: 0, rate: 1, muted: false, fadeIn: 0, fadeOut: 0 })
    expect(withClip({ rate: 2 }, { rate: 1 })).toBeUndefined()
    expect(withClip(undefined, { rate: 0.1, fadeOut: 300 })).toEqual({ rate: 0.25, fadeOut: 300 })
  })

  it('trimming the left edge moves start and offset together and Alt slips', () => {
    const el = clip({ time: { start: 1000, end: 4000 }, clip: { rate: 2 } })
    trimStart(el, 1500, 5000)
    expect(el.time).toEqual({ start: 1500, end: 4000 })
    expect(el.clip).toEqual({ offset: 1000, rate: 2 })
    // back before the source's start: stops where the offset is 0
    trimStart(el, 0, 5000)
    expect(el.time).toEqual({ start: 1000, end: 4000 })
    expect(el.clip).toEqual({ rate: 2 })
    // Alt: a slip moves the start only
    trimStart(el, 2000, 5000, true)
    expect(el.time).toEqual({ start: 2000, end: 4000 })
    expect(el.clip).toEqual({ rate: 2 })
    // the time keeps at least 100 ms
    trimStart(el, 3990, 5000)
    expect(el.time).toEqual({ start: 3900, end: 4000 })
  })

  it('ten edits keep picture and sound on source time after reopening', async () => {
    const doc = createDocument({ width: 1280, height: 720 })
    doc.kind = 'video'
    const page = doc.pages[0]!
    page.advanceAfter = 8000
    let tail = clip({ clip: { rate: 0.5 } })
    page.elements = [tail]
    for (let i = 1; i <= 5; i++) trimStart(tail, i * 501, 8000)
    for (let i = 6; i <= 10; i++) {
      tail = splitClip(tail, i * 501, 8000, 'part' + i)!
      page.elements.push(tail)
    }
    const saved = await readGlad(await writeGlad(doc))
    const sounds = planAudio(saved, planVideo(saved, { pages: [0], perPage: 8000 }))
    expect(sounds).toHaveLength(6)
    saved.pages[0]!.elements.forEach((element, i) => {
      const start = (i + 5) * 501
      const end = i === 5 ? 8000 : start + 501
      expect(sourceAt(element as MediaElement, 0).at).toBe(start / 2)
      expect(sounds[i]).toMatchObject({
        start,
        duration: end - start,
        offset: start / 2,
        rate: 0.5,
      })
    })
  })

  it('splitting at the playhead makes two elements that play on without a jump', () => {
    const el = clip({
      time: { start: 1000 },
      clip: { offset: 500, rate: 1.5, fadeIn: 200, fadeOut: 300 },
      animation: { effect: 'fade', trigger: 'auto', duration: 500, delay: 0, order: 0 },
    })
    const second = splitClip(el, 3000, 6000, 'b')!
    expect(el.time).toEqual({ start: 1000, end: 3000 })
    expect(el.clip).toEqual({ offset: 500, rate: 1.5, fadeIn: 200 })
    expect(el.animation).toBeDefined()
    expect(second.id).toBe('b')
    expect(second.time).toEqual({ start: 3000 })
    expect(second.clip).toEqual({ offset: 3500, rate: 1.5, fadeOut: 300 })
    expect(second.animation).toBeUndefined()
    // the frame just before the cut and the first frame after it are the same moment
    expect(sourceAt(el, 2000).at).toBe(sourceAt(second, 0).at)
    // too close to an edge: no split
    expect(splitClip(second, 3050, 6000, 'c')).toBeNull()
  })

  it('a video added to a scene takes a time from the playhead for its length', () => {
    const page: Page = { ...createPage(), advanceAfter: 6000 }
    page.elements.push(createShape())
    const added = clip({ duration: 3000 })
    page.elements.push(added)
    placeMedia(page, [added], { playhead: 2000, total: 6000 })
    expect(added.time).toEqual({ start: 2000, end: 5000 })
    // cut at the scene's end
    const long = clip({ duration: 9000 })
    page.elements.push(long)
    placeMedia(page, [long], { playhead: 2000, total: 6000 })
    expect(long.time).toEqual({ start: 2000 })
    expect(page.advanceAfter).toBe(6000)
  })

  it('a video dropped on an empty scene gives the scene its length', () => {
    const page: Page = createPage()
    const added = clip({ duration: 12_000 })
    page.elements.push(added)
    placeMedia(page, [added], { playhead: 0, total: 5000 })
    expect(page.advanceAfter).toBe(12_000)
    expect(added.time).toBeUndefined()
  })

  it('a media element plays by itself unless it has media commands', () => {
    expect(autoplays(clip())).toBe(true)
    expect(
      autoplays(
        clip({ animation: { effect: 'play', trigger: 'click', duration: 0, delay: 0, order: 0 } }),
      ),
    ).toBe(false)
    expect(autoplays(createShape())).toBe(false)
  })

  it('a media element in a video plays from when it is shown without a Play command', () => {
    const fade = {
      effect: 'fade' as const,
      trigger: 'auto' as const,
      duration: 800,
      delay: 300,
      order: 0,
    }
    const page: Page = {
      ...createPage(),
      elements: [
        createShape({ id: 's', animation: fade }),
        clip({
          id: 'v',
          time: { start: 1000, end: 3000 },
          clip: { offset: 500, rate: 2, muted: true },
        }),
      ],
    }
    const ctx = { width: 1920, height: 1080, seed: '', video: true }
    const at = (steps: Step[]) => {
      let t = 0
      return steps.map((s) => ({ id: s.id, effect: s.effect, at: (t += s.delay), clip: s.clip }))
    }
    const auto = at(buildTimeline(page, ctx).auto)
    expect(auto).toEqual([
      { id: 's', effect: 'fade', at: 300, clip: undefined },
      { id: 'v', effect: 'play', at: 1000, clip: { offset: 500, rate: 2, muted: true } },
      { id: 'v', effect: 'pause', at: 3000, clip: { offset: 500, rate: 2, muted: true } },
    ])
    // the other steps keep their starts; another kind plays nothing by itself
    expect(groupEnd(buildTimeline(page).auto)).toBe(1100)
    expect(buildTimeline(page).auto.some((s) => s.id === 'v')).toBe(false)
    // one with a Play command keeps it (after the chain before it, from its start), with
    // its clip's offset and rate
    const commanded = page.elements[1] as MediaElement
    commanded.animation = { effect: 'play', trigger: 'click', duration: 0, delay: 0, order: 1 }
    const steps = at(buildTimeline(page, ctx).auto).filter((s) => s.id === 'v')
    expect(steps).toEqual([
      { id: 'v', effect: 'play', at: 1300, clip: { offset: 500, rate: 2, muted: true } },
    ])
  })
})
