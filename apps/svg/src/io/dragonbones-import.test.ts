// SPDX-License-Identifier: Apache-2.0
// The skeleton and its pictures are made here (CC0), written by the published format notes.
import { strToU8, unzipSync, zipSync } from 'fflate'
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import { encodePng } from '@gladoffice/platform/png'
import { describe, expect, it } from 'vitest'
import { lottieBatch } from '../agent/lottie-op'
import { boneWorldMatrices, poseAt } from '../bones/pose'
import { displayProjectAt } from '../engine/apply'
import { applyMatrix, matrixForTransform } from '../model/geometry'
import type { Project, Vec2 } from '../model/types'
import { importLottieBytes } from './lottie-file'
import { cutPng, readPng } from './png-region'
import { readSvgFile, serializeSvgFile } from './svg-file'

const skeleton = (
  change: Record<string, unknown> = {},
  animation: Record<string, unknown> = {},
) => ({
  name: 'crane',
  version: '5.5',
  compatibleVersion: '5.5',
  frameRate: 20,
  armature: [
    {
      name: 'crane',
      type: 'Armature',
      bone: [
        { name: 'root' },
        {
          name: 'arm',
          parent: 'root',
          length: 40,
          transform: { x: 10, y: -30, skX: -90, skY: -90 },
        },
        { name: 'fore', parent: 'arm', length: 40, transform: { x: 40 } },
        { name: 'hook', parent: 'root', transform: { x: 60, y: -60 } },
      ],
      slot: [
        { name: 'beam', parent: 'arm' },
        { name: 'light', parent: 'fore', displayIndex: 0 },
      ],
      skin: [
        {
          slot: [
            { name: 'beam', display: [{ name: 'beam', transform: { x: 20 } }] },
            {
              name: 'light',
              display: [{ name: 'off' }, { name: 'on' }, { name: 'box', type: 'boundingBox' }],
            },
          ],
        },
      ],
      ik: [],
      animation: [
        {
          name: 'idle',
          duration: 20,
          playTimes: 0,
          bone: [
            {
              name: 'root',
              translateFrame: [
                { duration: 20, tweenEasing: 0 },
                { duration: 0, x: 40 },
              ],
            },
            {
              name: 'arm',
              rotateFrame: [
                { duration: 10, tweenEasing: 0, rotate: 0, clockwise: 1 },
                { duration: 10, rotate: -90 },
                { duration: 0, rotate: 10 },
              ],
            },
          ],
          slot: [
            {
              name: 'light',
              displayFrame: [{ duration: 10 }, { duration: 5, value: 1 }, { value: -1 }],
            },
          ],
          ...animation,
        },
      ],
      defaultActions: [{ gotoAndPlay: 'idle' }],
      ...change,
    },
  ],
})

/** 20 × 10: the beam (10 × 4) in red, the lights (3 × 3) in green and blue */
function atlas() {
  const rgba = new Uint8Array(20 * 10 * 4)
  const paint = (x: number, y: number, w: number, h: number, color: number[]) => {
    for (let row = y; row < y + h; row += 1)
      for (let at = x; at < x + w; at += 1) rgba.set(color, (row * 20 + at) * 4)
  }
  paint(0, 0, 10, 4, [255, 0, 0, 255])
  paint(10, 0, 3, 3, [0, 255, 0, 255])
  paint(13, 0, 3, 3, [0, 0, 255, 255])
  return encodePng(20, 10, rgba)
}
const zip = (json: object) =>
  zipSync({
    'crane/crane_ske.json': strToU8(JSON.stringify(json)),
    'crane/crane_tex.json': strToU8(
      JSON.stringify({
        imagePath: 'crane_tex.png',
        SubTexture: [
          { name: 'beam', x: 0, y: 0, width: 10, height: 4 },
          // trimmed: 3 × 3 of a 5 × 7 picture, one in from the left, two from the top
          {
            name: 'off',
            x: 10,
            y: 0,
            width: 3,
            height: 3,
            frameX: -1,
            frameY: -2,
            frameWidth: 5,
            frameHeight: 7,
          },
          { name: 'on', x: 13, y: 0, width: 3, height: 3 },
        ],
      }),
    ),
    'crane/crane_tex.png': atlas(),
  })
const read = async (json: object, zipped = true) =>
  importLottieBytes(zipped ? zip(json) : strToU8(JSON.stringify(json)))

/** where a point of a layer's own coordinates is drawn at `ms` */
function drawnAt(project: Project, slot: string, part: string, point: Vec2, ms: number): Vec2 {
  const { nodes } = displayProjectAt(project, ms)
  return [part, slot].reduce(
    (at, id) => applyMatrix(matrixForTransform(nodes[id]!.transform), at),
    point,
  )
}

describe('a DragonBones skeleton', () => {
  it('its bones, slots and pictures lie as the skeleton says, on the artboard', async () => {
    const { project, warningMessages, json } = await read(skeleton())
    expect(json).toBeNull()
    expect(warningMessages).toEqual([])
    expect(project).toMatchObject({ name: 'crane', fps: 20, duration: 1000 })
    expect(project.loop).toBeUndefined()
    expect(
      Object.values(project.bones!).map(({ name, parentId, length }) => [name, parentId, length]),
    ).toEqual([
      ['root', null, 0],
      ['arm', 'bone-1', 40],
      ['fore', 'bone-2', 40],
      ['hook', 'bone-1', 0],
    ])
    const root = project.bones!['bone-1']!
    // the beam's middle is 20 up the arm, which points up from 10, -30
    const beam = drawnAt(project, 'slot-1', 'slot-1-1', { x: 5, y: 2 }, 0)
    expect([beam.x - root.x, beam.y - root.y].map(Math.round)).toEqual([10, -50])
    // the trimmed light: its left top corner is 1.5 and 1.5 before the middle of 5 × 7
    const light = drawnAt(project, 'slot-2', 'slot-2-1', { x: 1.5, y: 1.5 }, 0)
    expect(light.x - root.x).toBeCloseTo(10)
    expect(light.y - root.y).toBeCloseTo(-70)
    expect(root.x).toBeGreaterThan(0)
    expect(project.width).toBeGreaterThan(root.x + 60)
  })

  it('its animation moves the bones and swaps the displays', async () => {
    const { project } = await read(skeleton())
    const at = (ms: number) => poseAt(project, ms)
    const root = project.bones!['bone-1']!
    expect(at(500)['bone-1']!.x - root.x).toBeCloseTo(20)
    // once round clockwise to -90, held, then on to 10 at the end
    expect(at(250)['bone-2']!.rotation).toBeCloseTo(-90 + 135)
    expect(at(900)['bone-2']!.rotation).toBeCloseTo(-90 + 270)
    expect(at(1000)['bone-2']!.rotation).toBeCloseTo(-90 + 370)
    const seen = (ms: number) => {
      const { nodes } = displayProjectAt(project, ms)
      return [nodes['slot-2-1']!.opacity, nodes['slot-2-2']!.opacity]
    }
    expect([0, 499, 500, 749, 750, 1000].map(seen)).toEqual([
      [1, 0],
      [1, 0],
      [0, 1],
      [0, 1],
      [0, 0],
      [0, 0],
    ])
  })

  it('a limb with IK reaches its target, and a keyed weight lets it go', async () => {
    const { project } = await read(
      skeleton(
        { ik: [{ name: 'reach', bone: 'fore', target: 'hook', chain: 1, bendPositive: false }] },
        {
          bone: [],
          ik: [
            {
              name: 'reach',
              frame: [
                { duration: 20, tweenEasing: 0 },
                { duration: 0, weight: 0 },
              ],
            },
          ],
        },
      ),
    )
    expect(project.ik).toMatchObject([
      { boneIds: ['bone-2', 'bone-3'], targetId: 'bone-4', bend: -1 },
    ])
    const tip = (ms: number) =>
      applyMatrix(boneWorldMatrices(project, poseAt(project, ms)).get('bone-3')!, { x: 40, y: 0 })
    const root = project.bones!['bone-1']!
    expect(tip(0).x - root.x).toBeCloseTo(60)
    expect(tip(0).y - root.y).toBeCloseTo(-60)
    expect(tip(1000).x - root.x).toBeCloseTo(10)
    expect(tip(1000).y - root.y).toBeCloseTo(-110)
  })

  it('a picture goes where its bone goes', async () => {
    const { project } = await read(skeleton())
    expect(project.nodes['slot-1']).toMatchObject({ boneId: 'bone-2' })
    const at = (ms: number) => drawnAt(project, 'slot-1', 'slot-1-1', { x: 5, y: 2 }, ms)
    const [before, after] = [at(0), at(1000)]
    // 40 along with the root, and 10° with the arm 20 above its pivot
    expect(after.x - before.x).toBeCloseTo(40 + 20 * Math.sin(Math.PI / 18))
    expect(after.y - before.y).toBeCloseTo(20 - 20 * Math.cos(Math.PI / 18))
  })

  it('turns onward by clockwise from where the last turn ended', async () => {
    const rotateFrame = [
      { duration: 10, rotate: 0, clockwise: 2, tweenEasing: 0 },
      { duration: 10, rotate: -90, clockwise: 1, tweenEasing: 0 },
      { duration: 0, rotate: 0 },
    ]
    const { project } = await read(skeleton({}, { bone: [{ name: 'root', rotateFrame }] }))
    expect([0, 500, 1000].map((ms) => poseAt(project, ms)['bone-1']!.rotation)).toEqual([
      0, 630, 720,
    ])
  })

  it('a bone listed before its parent keeps it, and its limb both bones', async () => {
    const { bone } = skeleton().armature[0]! as unknown as { bone: object[] }
    const { project } = await read(
      skeleton({
        bone: [bone[2], bone[0], bone[1], bone[3]],
        ik: [{ name: 'reach', bone: 'fore', target: 'hook', chain: 1 }],
      }),
    )
    expect(project.bones!['bone-1']!.parentId).toBe('bone-3')
    expect(project.ik![0]!.boneIds).toEqual(['bone-3', 'bone-1'])
  })

  it('a bend flips at its own frame, and a hidden slot fades in', async () => {
    const curve = [0.25, 0.25, 0.4, 0.75, 0.5, 0.75, 0.75, 0.8, 0.9, 1]
    const { project } = await read(
      skeleton(
        {
          slot: [{ name: 'beam', parent: 'arm', color: { aM: 0 } }],
          ik: [{ name: 'reach', bone: 'fore', target: 'hook', chain: 1 }],
        },
        {
          ik: [{ name: 'reach', frame: [{ duration: 20, curve }, { bendPositive: false }] }],
          slot: [{ name: 'beam', colorFrame: [{ duration: 20, value: { aM: 100 } }] }],
        },
      ),
    )
    const bend = project.tracks.find(({ property }) => property === 'ikBend')!
    expect(bend.keyframes.map(({ time, value }) => [time, value])).toEqual([
      [0, 1],
      [1000, -1],
    ])
    expect(displayProjectAt(project, 0).nodes['slot-1']!.opacity).toBe(1)
  })

  it('a zip made on macOS opens, its hidden files passed over', async () => {
    const hidden = Uint8Array.of(0, 5, 22, 7, 0)
    const files = { ...unzipSync(zip(skeleton())), '__MACOSX/crane/._crane_ske.json': hidden }
    const { project, warnings } = await importLottieBytes(zipSync(files))
    expect(warnings).toEqual([])
    expect(Object.keys(project.bones!)).toHaveLength(4)
  })

  it('eases as the frames say, through the points of a long curve', async () => {
    const curve = [0, 0.25, 0.25, 0.5, 0.5, 0.5, 0.75, 0.5, 1, 0.75]
    const { project } = await read(
      skeleton(
        {},
        {
          bone: [
            {
              name: 'root',
              translateFrame: [
                { duration: 20, curve },
                { duration: 0, x: 40 },
              ],
            },
            {
              name: 'arm',
              translateFrame: [
                { duration: 20, tweenEasing: -1 },
                { duration: 0, x: 40 },
              ],
            },
            { name: 'hook', translateFrame: [{ duration: 20 }, { duration: 0, x: 40 }] },
          ],
        },
      ),
    )
    const x = (id: string, ms: number) => poseAt(project, ms)[id]!.x - project.bones![id]!.x
    expect(x('bone-1', 500)).toBeCloseTo(20)
    expect(x('bone-2', 500)).toBeCloseTo(10)
    expect(x('bone-4', 999)).toBe(0)
  })

  it('says what it leaves out', async () => {
    const { warningMessages, warnings } = await read(
      skeleton({
        bone: [{ name: 'root', transform: { scX: 2 } }],
        slot: [{ name: 'beam', parent: 'root', color: { rM: 50 } }],
        animation: [{ name: 'a' }, { name: 'b' }, { name: 'c' }],
        defaultActions: [{ gotoAndPlay: 'b' }],
      }),
    )
    expect(warningMessages.map(({ key }) => key)).toEqual([
      'io.dragonbones.scale',
      'io.dragonbones.other',
      'io.dragonbones.animations',
    ])
    expect(warnings[2]).toBe('The animation “b” was imported; 2 other animation(s) were left out.')
    const alone = await read(skeleton(), false)
    expect(alone.warningMessages.map(({ key }) => key)).toEqual(['io.dragonbones.pictures'])
    expect(Object.keys(alone.project.bones!)).toHaveLength(4)
    await expect(read({ ...skeleton(), compatibleVersion: '4.5' })).rejects.toThrow('5.5')
  })

  it('the importLottie op takes one too, for the AI, the CLI and MCP', async () => {
    const file = bytesToDataUrl(zip(skeleton()), 'application/octet-stream')
    const imported = await lottieBatch([{ op: 'importLottie', file }])
    expect(imported.get(0)).toMatchObject({ project: { name: 'crane' }, warnings: [] })
  })

  it('is saved as an SVG that opens as it was', async () => {
    const { project } = await read(skeleton())
    const opened = readSvgFile(serializeSvgFile(project), 'crane.svg').project
    expect(opened.bones).toEqual(project.bones)
    expect(opened.tracks).toEqual(project.tracks)
    expect(opened.nodes).toEqual(project.nodes)
  })
})

describe('a part of a PNG', () => {
  it('is cut out pixel for pixel, and never from outside', () => {
    const pixels = readPng(atlas())!
    expect(pixels).toMatchObject({ width: 20, height: 10 })
    const part = readPng(cutPng(pixels, { x: 12, y: 1, width: 2, height: 1 })!)!
    expect([...part.rgba]).toEqual([0, 255, 0, 255, 0, 0, 255, 255])
    expect(cutPng(pixels, { x: 15, y: 0, width: 10, height: 1 })).toBeNull()
    expect(readPng(new Uint8Array(40))).toBeNull()
  })
})
