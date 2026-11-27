// SPDX-License-Identifier: Apache-2.0
// docs/spec/svg-asset-library.md, 11 (Opening an asset).
import { describe, expect, it } from 'vitest'
import { partMatrices } from '../bones/pose'
import { readSvgFile, serializeSvgFile } from '../io/svg-file'
import { DOG, PERSON } from './testing'

describe('opening an asset', () => {
  it('opens a schema 1 asset with its rig and swatches', () => {
    const text = PERSON.replace('"format":1', '"format":"glad-svg-asset","schema":1')
    const { project, fromMetadata } = readSvgFile(text, 'people-walker-jacket-flat-cut.svg')
    expect(fromMetadata).toBe(false)
    expect(project.name).toBe('Walker in a jacket')
    expect(project.asset).toEqual({
      id: 'people-walker-jacket-flat-cut',
      rig: 'humanoid-v1',
      view: 'side',
    })
    expect(project.swatches?.map((swatch) => swatch.id)).toEqual([
      'skin',
      'hair',
      'primary',
      'secondary',
      'light',
      'accent',
    ])
    // 18 bones of the rig and 4 IK targets
    expect(Object.keys(project.bones!)).toHaveLength(22)
    expect(project.bones!['shin-r'].parentId).toBe('thigh-r')
    expect(project.bones!['foot-r-target']).toMatchObject({
      name: 'foot-r-target',
      parentId: null,
      length: 0,
    })
    expect(project.ik!.map((ik) => [ik.id, ik.boneIds, ik.targetId])).toContainEqual([
      'leg-r-ik',
      ['thigh-r', 'shin-r'],
      'foot-r-target',
    ])
    // a straight-ish limb bends as the rig says: the near knee forward, the near elbow back
    expect(project.ik!.find((ik) => ik.id === 'leg-r-ik')!.bend).toBe(-1)
    expect(project.ik!.find((ik) => ik.id === 'arm-r-ik')!.bend).toBe(1)
    // every bone group is a group attached to its bone, in draw order
    const groups = project.rootIds.map((id) => project.nodes[id])
    expect(groups.map((node) => [node.type, node.boneId, node.name])[0]).toEqual([
      'group',
      'thigh-l',
      'thigh-l',
    ])
    expect(groups.every((node) => node.type === 'group' && node.boneId === node.name)).toBe(true)
    expect(groups.some((node) => node.attrs?.['data-gladoffice-bone'])).toBe(false)
    // swatch names stay on the shapes
    const child = project.nodes[(groups[0] as { children: string[] }).children[0]]
    expect(child.attrs?.['data-gladoffice-swatch']).toBe('secondary.shade')
  })

  it('opens a legacy asset and normalises its top view', () => {
    const legacy = PERSON.replace('"view":"side"', '"view":"top-down"')
    const { project } = readSvgFile(legacy, 'person.svg')
    expect(project.asset?.view).toBe('top')
    expect(project.bones?.head).toBeDefined()
    const oldDrawing = serializeSvgFile(project).replace('"view": "top"', '"view": "top-down"')
    expect(readSvgFile(oldDrawing, 'drawing.svg').project.asset?.view).toBe('top')
  })

  it('opens a newer major asset as plain SVG', () => {
    const future = PERSON.replace('"format":1', '"format":"glad-svg-asset","schema":1').replace(
      '"schema":1',
      '"schema":2',
    )
    const { project } = readSvgFile(future, 'person.svg')
    expect(project.rootIds.length).toBeGreaterThan(0)
    expect(project.asset).toBeUndefined()
    expect(project.bones).toBeUndefined()
  })

  it('opening an asset moves nothing in the setup pose', () => {
    for (const text of [PERSON, DOG]) {
      const { project } = readSvgFile(text, 'asset.svg')
      for (const matrix of partMatrices(project, null).values()) {
        expect(
          Math.abs(matrix.a - 1) + Math.abs(matrix.b) + Math.abs(matrix.e) + Math.abs(matrix.f),
        ).toBeLessThan(1e-6)
      }
    }
  })

  it('an asset framed by a wider viewBox keeps its bones on its parts', () => {
    const framed = PERSON.replace('viewBox="0 0 1000 1000"', 'viewBox="240 -760 3200 1800"')
    const { project } = readSvgFile(framed, 'scene.svg')
    expect(project.bones!.root).toMatchObject({ x: 500 - 240, y: 940 + 760 })
    for (const matrix of partMatrices(project, null).values())
      expect(Math.abs(matrix.e) + Math.abs(matrix.f)).toBeLessThan(1e-6)
  })

  it("an opened asset saves as the editor's own file and keeps its swatches", () => {
    const opened = readSvgFile(PERSON, 'person.svg').project
    const text = serializeSvgFile(opened)
    expect(text).not.toContain('gladoffice:asset')
    expect(text).toContain('data-gladoffice-swatch="secondary.shade"')
    const reopened = readSvgFile(text, 'person.svg')
    expect(reopened.fromMetadata).toBe(true)
    expect(reopened.project.swatches).toEqual(opened.swatches)
    expect(reopened.project.asset).toEqual(opened.asset)
    expect(reopened.project.ik).toEqual(opened.ik)
  })
})
