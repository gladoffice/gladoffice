// SPDX-License-Identifier: Apache-2.0
// Frame-sequence export of the SVG editor (docs/spec/svg-editor.md, Export): one PNG per
// planned frame in a ZIP, with a fake rasterizer.
import { strFromU8, strToU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { applyMotion, rootTravel } from '../library/motion'
import { PERSON } from '../library/testing'
import { createBlankProject, createRect } from '../model/factories'
import type { Project } from '../model/types'
import { exportFrameSequence, sheetLayout, type SheetCanvas } from './frames-export'
import type { Rasterizer } from './png-export'
import { formatSvgNumber } from './svg-serialization'
import { readSvgFile } from './svg-file'

function movingProject(overrides: Partial<Project> = {}): Project {
  const rect = createRect({ id: 'box', name: 'Box', width: 40, height: 40 })
  return {
    ...createBlankProject(),
    width: 201,
    height: 101,
    fps: 10,
    duration: 1000,
    nodes: { [rect.id]: rect },
    rootIds: [rect.id],
    tracks: [
      {
        id: 'track',
        nodeId: rect.id,
        property: 'x',
        keyframes: [
          { id: 'a', time: 0, value: 0, easing: { kind: 'linear' } },
          { id: 'b', time: 1000, value: 100, easing: { kind: 'linear' } },
        ],
      },
    ],
    ...overrides,
  }
}

interface Call {
  svg: string
  width: number
  height: number
}

const fakeRasterizer =
  (calls: Call[]): Rasterizer =>
  async (svg, width, height) => {
    calls.push({ svg, width, height })
    return new Uint8Array([0x89, 0x50, 0x4e, 0x47, calls.length])
  }

interface Draw {
  page: number
  x: number
  y: number
  png: number[]
}

/** Sheet pages that record where each frame is drawn; a page's bytes are its size. */
const fakeSheet =
  (draws: Draw[], pages: { width: number; height: number }[]): SheetCanvas =>
  (width, height) => {
    const page = pages.push({ width, height })
    return {
      draw: async (png, x, y) => void draws.push({ page, x, y, png: [...png] }),
      finish: async () => strToU8(`${width}x${height}`),
    }
  }

const json = (files: Record<string, Uint8Array>, name: string) =>
  JSON.parse(strFromU8(files[name]!)) as Record<string, any>

/** Loaded machines make the frame loop slow. */
const SLOW = 30_000

describe('exportFrameSequence', () => {
  it(
    'a frame sequence zips one PNG per frame with padded names',
    async () => {
      const calls: Call[] = []
      const progress: number[] = []
      const zip = await exportFrameSequence(movingProject(), {
        scale: 1,
        fps: 4,
        background: null,
        onProgress: (frame) => progress.push(frame),
        rasterize: fakeRasterizer(calls),
        sheet: fakeSheet([], []),
      })
      const files = unzipSync(zip)
      expect(Object.keys(files).filter((name) => name.startsWith('frame-'))).toEqual([
        'frame-0001.png',
        'frame-0002.png',
        'frame-0003.png',
        'frame-0004.png',
      ])
      expect([...files['frame-0003.png']!]).toEqual([0x89, 0x50, 0x4e, 0x47, 3])
      // odd sizes stay, frames keep their alpha, sampled at frame / fps
      expect(calls[0]).toMatchObject({ width: 201, height: 101 })
      expect(calls[0]!.svg).not.toContain('<rect x="0" y="0" width="201"')
      expect(calls[2]!.svg).toContain('x="50"')
      expect(progress).toEqual([1, 2, 3, 4])
    },
    SLOW,
  )

  it(
    'names are as wide as the frame count needs, at least four digits',
    async () => {
      // an empty drawing keeps the 10010 frames cheap
      const empty = movingProject({
        duration: 1001000,
        fps: 10,
        nodes: {},
        rootIds: [],
        tracks: [],
      })
      const zip = await exportFrameSequence(empty, {
        scale: 0.01,
        background: '#000000',
        rasterize: async () => new Uint8Array([1]),
        sheet: fakeSheet([], []),
      })
      const names = Object.keys(unzipSync(zip)).filter((name) => name.startsWith('frame-'))
      expect(names).toHaveLength(10010)
      expect(names[0]).toBe('frame-00001.png')
      expect(names.at(-1)).toBe('frame-10010.png')
    },
    SLOW,
  )

  it(
    'Cancel stops the frame sequence and returns nothing',
    async () => {
      const controller = new AbortController()
      let drawn = 0
      const error = await exportFrameSequence(movingProject(), {
        scale: 1,
        background: null,
        signal: controller.signal,
        rasterize: async () => {
          if (++drawn === 2) controller.abort()
          return new Uint8Array([1])
        },
        sheet: fakeSheet([], []),
      }).catch((e: unknown) => e)
      expect((error as DOMException).name).toBe('AbortError')
      expect(drawn).toBe(2)
    },
    SLOW,
  )
})

describe('sprite sheet', () => {
  it(
    'a sprite sheet lays frames on an even grid with 2 px gaps',
    async () => {
      const draws: Draw[] = []
      const pages: { width: number; height: number }[] = []
      const zip = await exportFrameSequence(movingProject(), {
        scale: 1,
        fps: 4,
        background: null,
        name: 'box',
        rasterize: fakeRasterizer([]),
        sheet: fakeSheet(draws, pages),
      })
      const files = unzipSync(zip)
      expect(Object.keys(files).sort()).toEqual([
        'box.json',
        'box.png',
        'frame-0001.png',
        'frame-0002.png',
        'frame-0003.png',
        'frame-0004.png',
      ])
      // ceil(sqrt(4)) = 2 columns of 201 x 101 cells, 2 px apart, no outer margin
      expect(pages).toEqual([{ width: 404, height: 204 }])
      expect(draws.map(({ x, y }) => [x, y])).toEqual([
        [0, 0],
        [203, 0],
        [0, 103],
        [203, 103],
      ])
      // the cells are the frame files
      expect(draws[2]!.png).toEqual([...files['frame-0003.png']!])
      expect(strFromU8(files['box.png']!)).toBe('404x204')
      expect(sheetLayout(10, 120, 80)).toEqual({ columns: 4, rows: 3, perPage: 12, pages: 1 })
    },
    SLOW,
  )

  it(
    'a sheet over 4096 px splits into pages',
    async () => {
      // 1000 px cells: four fit a side (4 x 1000 + 3 x 2 <= 4096), so 16 a page
      expect(sheetLayout(20, 1000, 1000)).toEqual({ columns: 4, rows: 4, perPage: 16, pages: 2 })
      // tall cells take more columns rather than more pages
      expect(sheetLayout(30, 100, 1000)).toEqual({ columns: 8, rows: 4, perPage: 32, pages: 1 })
      // a cell larger than a page gets a page of its own
      expect(sheetLayout(3, 5000, 100)).toEqual({ columns: 1, rows: 1, perPage: 1, pages: 3 })

      const empty = movingProject({
        width: 1000,
        height: 1000,
        duration: 2000,
        nodes: {},
        rootIds: [],
        tracks: [],
      })
      const draws: Draw[] = []
      const pages: { width: number; height: number }[] = []
      const zip = await exportFrameSequence(empty, {
        scale: 1,
        background: null,
        name: 'walk',
        rasterize: fakeRasterizer([]),
        sheet: fakeSheet(draws, pages),
      })
      const files = unzipSync(zip)
      // 20 frames: a full 4 x 4 page and a page of one row
      expect(pages).toEqual([
        { width: 4006, height: 4006 },
        { width: 4006, height: 1000 },
      ])
      expect(
        Object.keys(files)
          .filter((name) => name.startsWith('walk'))
          .sort(),
      ).toEqual(['walk-1.json', 'walk-1.png', 'walk-2.json', 'walk-2.png'])
      const second = json(files, 'walk-2.json')
      expect(Object.keys(second.frames)).toEqual([
        'walk-0017',
        'walk-0018',
        'walk-0019',
        'walk-0020',
      ])
      expect(second.frames['walk-0018'].frame).toEqual({ x: 1002, y: 0, w: 1000, h: 1000 })
      expect(second.animations).toEqual({
        walk: ['walk-0017', 'walk-0018', 'walk-0019', 'walk-0020'],
      })
      expect(second.meta).toMatchObject({
        image: 'walk-2.png',
        size: { w: 4006, h: 1000 },
        frameTags: [{ name: 'walk', from: 0, to: 3, direction: 'forward' }],
        related_multi_packs: ['walk-1.json'],
      })
      expect(json(files, 'walk-1.json').meta.related_multi_packs).toEqual(['walk-2.json'])
      expect(draws.filter((draw) => draw.page === 2)).toHaveLength(4)
    },
    SLOW,
  )

  it(
    'the atlas JSON names every frame with its rect and duration',
    async () => {
      const zip = await exportFrameSequence(movingProject(), {
        scale: 1,
        fps: 4,
        background: null,
        name: 'box',
        rasterize: fakeRasterizer([]),
        sheet: fakeSheet([], []),
      })
      const cell = (x: number, y: number) => ({
        frame: { x, y, w: 201, h: 101 },
        rotated: false,
        trimmed: false,
        spriteSourceSize: { x: 0, y: 0, w: 201, h: 101 },
        sourceSize: { w: 201, h: 101 },
        duration: 250,
      })
      expect(json(unzipSync(zip), 'box.json')).toEqual({
        frames: {
          'box-0001': cell(0, 0),
          'box-0002': cell(203, 0),
          'box-0003': cell(0, 103),
          'box-0004': cell(203, 103),
        },
        animations: { box: ['box-0001', 'box-0002', 'box-0003', 'box-0004'] },
        meta: {
          app: 'GladOffice',
          version: '1',
          image: 'box.png',
          format: 'RGBA8888',
          size: { w: 404, h: 204 },
          scale: '1',
          fps: 4,
          frameTags: [{ name: 'box', from: 0, to: 3, direction: 'forward' }],
          travel: { x: 0 },
        },
      })
    },
    SLOW,
  )

  it(
    'a travelling motion is drawn in place on the sheet with its speed in meta',
    async () => {
      let count = 0
      const person = readSvgFile(PERSON, 'person.svg').project
      const walk = applyMotion(person, 'walk', 0, () => `k${(count += 1)}`)
      const travel = rootTravel(walk)!
      const calls: Call[] = []
      const draws: Draw[] = []
      const zip = await exportFrameSequence(walk, {
        scale: 0.1,
        fps: 10,
        background: null,
        name: 'walk',
        rasterize: fakeRasterizer(calls),
        sheet: fakeSheet(draws, []),
      })
      const files = unzipSync(zip)
      const frames = Object.keys(files).filter((name) => name.startsWith('frame-'))
      // each frame twice: as drawn for its file, shifted back by its travel for the sheet
      expect(calls).toHaveLength(frames.length * 2)
      const shift = (t: number) => `<g transform="translate(${formatSvgNumber(-travel(t))} 0)">`
      expect(calls[0]!.svg).not.toContain('<g transform="translate(')
      expect(calls[11]!.svg).toContain(shift(500))
      expect(calls[10]!.svg).not.toContain(shift(500))
      // the sheet's cell is the shifted picture, the file the one as drawn
      expect(draws[5]!.png).toEqual([0x89, 0x50, 0x4e, 0x47, 12])
      expect([...files['frame-0006.png']!].at(-1)).toBe(11)
      const speed = (travel(walk.duration) / walk.duration) * 1000 * 0.1
      expect(speed).toBeGreaterThan(10)
      expect(json(files, 'walk.json').meta.travel.x).toBeCloseTo(speed, 2)
    },
    SLOW,
  )
})
