// SPDX-License-Identifier: Apache-2.0
// Background music (docs/spec/editors.md, Background music).
import { describe, expect, it } from 'vitest'
import { playsWithSlide } from '../animation/effects'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { editor } from '../store/editorStore.svelte'
import { createDocument, createShape } from '../utils/factory'
import type { MediaElement } from '../types'
import {
  backgroundMusicElement,
  clampMusicOptions,
  defaultMusicOptions,
  isBackgroundMusic,
  MUSIC_ICON,
  shapeSamples,
  shapesSamples,
  stereo,
} from './backgroundMusic'

const WAV = 'data:audio/wav;base64,UklGRg=='

describe('trim and fades shape the samples', () => {
  it('cuts to start–end and ramps the ends linearly', () => {
    const ones = new Float32Array(10).fill(1)
    const [out] = shapeSamples([ones], 1, { start: 2, end: 8, fadeIn: 2, fadeOut: 2 })
    expect([...out!]).toEqual([0, 0.5, 1, 1, 0.5, 0])
  })
  it('keeps every channel', () => {
    const left = Float32Array.from([1, 2, 3, 4])
    const right = Float32Array.from([5, 6, 7, 8])
    const out = shapeSamples([left, right], 2, { start: 0.5, end: 2, fadeIn: 0, fadeOut: 0 })
    expect(out.map((c) => [...c])).toEqual([
      [2, 3, 4],
      [6, 7, 8],
    ])
  })
  it('an untouched upload keeps its own bytes: only trim or fades need new samples', () => {
    const o = defaultMusicOptions(30)
    expect(shapesSamples({ ...o, volume: 0.4, loop: false }, 30)).toBe(false)
    expect(shapesSamples({ ...o, start: 1 }, 30)).toBe(true)
    expect(shapesSamples({ ...o, end: 20 }, 30)).toBe(true)
    expect(shapesSamples({ ...o, fadeOut: 2 }, 30)).toBe(true)
  })
})

describe('a shaped clip goes to the encoder as stereo', () => {
  it('a mono file plays on both sides', () => {
    const mono = Float32Array.from([0.5, -0.5])
    expect(stereo([mono], 48_000)).toEqual({ left: mono, right: mono, sampleRate: 48_000 })
  })
})

describe('fades never overlap and trim stays inside the piece', () => {
  it('clamps', () => {
    const o = clampMusicOptions(
      { start: -3, end: 99, volume: 2, fadeIn: 30, fadeOut: 30, loop: true },
      12,
    )
    expect(o).toEqual({ start: 0, end: 12, volume: 1, fadeIn: 10, fadeOut: 2, loop: true })
    const short = clampMusicOptions({ ...o, start: 8, end: 4 }, 12)
    expect(short.end).toBeGreaterThan(short.start)
    expect(short.fadeIn + short.fadeOut).toBeLessThanOrEqual(short.end - short.start + 1e-9)
  })
})

describe('background music is a looping audio clip that starts with the page', () => {
  it('sits in the top right corner with its volume, loop and a Play with the page', () => {
    const el = backgroundMusicElement({
      src: WAV,
      mimeType: 'audio/wav',
      source: { piece: 'lofi-rain', name: 'Rain' },
      options: { volume: 0.6, loop: true },
      pageWidth: 1920,
      page: [],
    })
    expect(el).toMatchObject({
      type: 'media',
      kind: 'audio',
      name: 'Rain',
      loop: true,
      volume: 0.6,
      music: { piece: 'lofi-rain', name: 'Rain' },
      x: 1920 - MUSIC_ICON - 16,
      y: 16,
      width: MUSIC_ICON,
    })
    expect(playsWithSlide(el)).toBe(true)
    expect(isBackgroundMusic(el)).toBe(true)
    // the .glad file keeps it
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.pages[0]!.elements.push(el)
    const back = parseGladOfficeFile(serializeDoc(doc)).pages[0]!.elements[0] as MediaElement
    expect(back.music).toEqual({ piece: 'lofi-rain', name: 'Rain' })
  })
  it('no loop and full volume leave the fields out', () => {
    const el = backgroundMusicElement({
      src: WAV,
      mimeType: 'audio/wav',
      source: { name: 'song' },
      options: { volume: 1, loop: false },
      pageWidth: 800,
      page: [],
    })
    expect(el.loop).toBeUndefined()
    expect(el.volume).toBeUndefined()
    expect(el.music).toEqual({ name: 'song' })
  })
})

describe("applying background music again replaces the page's clip in one undo step", () => {
  it('replaces, then undo restores the previous clip, then nothing', () => {
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.pages[0]!.elements.push(createShape({}))
    editor.loadDoc(doc)
    const make = (name: string) =>
      backgroundMusicElement({
        src: WAV,
        mimeType: 'audio/wav',
        source: { name },
        options: { volume: 1, loop: true },
        pageWidth: 1920,
        page: editor.page.elements,
      })
    editor.setBackgroundMusic(make('one'))
    editor.setBackgroundMusic(make('two'))
    const music = () => editor.page.elements.filter(isBackgroundMusic).map((e) => e.name)
    expect(music()).toEqual(['two'])
    expect(editor.page.elements).toHaveLength(2)
    editor.undo()
    expect(music()).toEqual(['one'])
    editor.undo()
    expect(music()).toEqual([])
    expect(editor.page.elements).toHaveLength(1)
  })
})

describe('a malformed stored score is dropped and the library piece is used', () => {
  it('keeps a score data URL and drops anything else', () => {
    const doc = createDocument({ width: 800, height: 600 })
    const score = `data:application/vnd.gladoffice.music+json;base64,${btoa('{"title":"x"}')}`
    const clip = (value: unknown) => {
      const el = backgroundMusicElement({
        src: WAV,
        mimeType: 'audio/wav',
        source: { piece: 'canon', name: 'Canon' },
        options: { volume: 1, loop: true },
        pageWidth: 800,
        page: [],
      })
      ;(el.music as Record<string, unknown>).score = value
      return el
    }
    doc.pages[0]!.elements.push(
      clip(score),
      clip('https://example.com/x.gladmusic'),
      clip('data:audio/mpeg;base64,AA=='),
      clip(42),
    )
    const back = parseGladOfficeFile(serializeDoc(doc)).pages[0]!.elements as MediaElement[]
    expect(back.map((e) => e.music)).toEqual([
      { piece: 'canon', name: 'Canon', score },
      { piece: 'canon', name: 'Canon' },
      { piece: 'canon', name: 'Canon' },
      { piece: 'canon', name: 'Canon' },
    ])
  })
})

describe('the trim settings round-trip through .glad and a malformed one is dropped', () => {
  it('keeps five numbers in range and drops anything else', () => {
    const doc = createDocument({ width: 800, height: 600 })
    const trim = { start: 1, end: 3, fadeIn: 0.5, fadeOut: 0, length: 10 }
    const clip = (value: unknown) => {
      const el = backgroundMusicElement({
        src: WAV,
        mimeType: 'audio/wav',
        source: { piece: 'canon', name: 'Canon' },
        options: { volume: 1, loop: true },
        pageWidth: 800,
        page: [],
      })
      ;(el.music as Record<string, unknown>).trim = value
      return el
    }
    doc.pages[0]!.elements.push(
      clip(trim),
      clip({ ...trim, end: 0.5 }),
      clip({ ...trim, end: 12 }),
      clip({ ...trim, fadeIn: -1 }),
      clip({ ...trim, length: 'long' }),
      clip(7),
    )
    const back = parseGladOfficeFile(serializeDoc(doc)).pages[0]!.elements as MediaElement[]
    expect(back.map((e) => e.music)).toEqual([
      { piece: 'canon', name: 'Canon', trim },
      ...Array.from({ length: 5 }, () => ({ piece: 'canon', name: 'Canon' })),
    ])
  })
})
