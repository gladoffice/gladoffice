// SPDX-License-Identifier: Apache-2.0
// The swatch panel's commands (docs/spec/svg-asset-library.md, 12).
import { hexToHsl } from '@gladoffice/ui/swatches'
import { describe, expect, it } from 'vitest'
import { readSvgFile, serializeSvgFile } from '../io/svg-file'
import { PERSON } from '../library/testing'
import { createBlankProject, createRect } from '../model/factories'
import type { Paint, Project, SceneNode, Stroke, Swatch } from '../model/types'
import { forAll, SetNodePropsCommand } from './commands'
import { Editor } from './editor.svelte'
import { SetSwatchCommand } from './swatch-commands'

const solid = (color: string): Paint => ({ kind: 'solid', color })
const stroke = (color: string): Stroke => ({
  paint: solid(color),
  width: 4,
  cap: 'round',
  join: 'round',
  dash: [],
  dashOffset: 0,
})
const shape = (id: string, ref: string | null, fill: Paint, line: Stroke | null = null) =>
  createRect({
    id,
    name: id,
    fill,
    stroke: line,
    ...(ref ? { attrs: { 'data-gladoffice-swatch': ref } } : {}),
  })

const SWATCHES: Swatch[] = [
  { id: 'skin', color: '#E9A77F', tones: { shade: '#BE795E' } },
  { id: 'hair', color: '#183E37' },
  { id: 'outline', color: '#2B2B2B' },
]

function project(nodes: SceneNode[], extra: Partial<Project> = {}): Project {
  return {
    ...createBlankProject(),
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
    rootIds: nodes.map((node) => node.id),
    swatches: SWATCHES,
    ...extra,
  }
}

function editorWith(p: Project): Editor {
  const editor = new Editor()
  editor.document.replaceProject(p, true)
  return editor
}

const fillOf = (p: Project, id: string) => (p.nodes[id].fill as { color: string }).color
const strokeOf = (p: Project, id: string) => (p.nodes[id].stroke!.paint as { color: string }).color

describe('swatch commands', () => {
  it('changing a swatch recolours every use in one undo step', () => {
    const opened = readSvgFile(PERSON, 'person.svg').project
    const editor = editorWith(opened)
    const uses = () =>
      Object.values(editor.document.project.nodes).filter((node) =>
        node.attrs?.['data-gladoffice-swatch']?.startsWith('secondary'),
      )
    expect(uses().length).toBeGreaterThan(3)
    // a picker drag: three steps with one merge key
    const origin = opened.swatches!.find((swatch) => swatch.id === 'secondary')!
    for (const color of ['#aa0000', '#cc2200', '#d03030'])
      editor.document.execute(SetSwatchCommand('secondary', color, 'drag-1', origin))
    const after = editor.document.project
    const secondary = after.swatches!.find((swatch) => swatch.id === 'secondary')!
    expect(secondary.color).toBe('#d03030')
    for (const node of uses()) {
      const ref = node.attrs!['data-gladoffice-swatch']
      const want = ref === 'secondary' ? secondary.color : secondary.tones!.shade
      expect((node.fill as { color: string }).color).toBe(want)
    }
    // other swatches are untouched
    expect(after.swatches!.find((swatch) => swatch.id === 'skin')).toEqual(
      opened.swatches!.find((swatch) => swatch.id === 'skin'),
    )
    editor.document.undo()
    expect(editor.document.project).toBe(opened)
    expect(editor.document.canUndo()).toBe(false)
  })

  it('changing a base colour moves its tones by the same HSL offset', () => {
    const p = project([
      shape('face', 'skin', solid('#E9A77F')),
      shape('neck', 'skin.shade', solid('#BE795E')),
    ])
    const editor = editorWith(p)
    editor.document.execute(SetSwatchCommand('skin', '#7fa0e9'))
    const skin = editor.document.project.swatches![0]
    const [from, shade, to, next] = ['#E9A77F', '#BE795E', '#7fa0e9', skin.tones!.shade!].map(
      (hex) => hexToHsl(hex)!,
    )
    expect(next.l - to.l).toBeCloseTo(shade.l - from.l, 2)
    expect(next.s - to.s).toBeCloseTo(shade.s - from.s, 2)
    expect(fillOf(editor.document.project, 'neck')).toBe(skin.tones!.shade)
    expect(fillOf(editor.document.project, 'face')).toBe('#7fa0e9')
  })

  it('a drag offsets the tones from the swatch it began with, not from a clamped step', () => {
    const editor = editorWith(project([]))
    const origin = SWATCHES[0]
    editor.document.execute(SetSwatchCommand('skin', '#ffffff', 'drag', origin))
    editor.document.execute(SetSwatchCommand('skin', '#E9A77F', 'drag', origin))
    expect(editor.document.project.swatches![0].tones!.shade!.toLowerCase()).toBe('#be795e')
  })

  it('changing a tone recolours only the elements that name it', () => {
    const p = project([
      shape('face', 'skin', solid('#E9A77F')),
      shape('neck', 'skin.shade', solid('#BE795E')),
    ])
    const editor = editorWith(p)
    editor.document.execute(SetSwatchCommand('skin.shade', '#553322'))
    const after = editor.document.project
    expect(after.swatches![0]).toEqual({
      id: 'skin',
      color: '#E9A77F',
      tones: { shade: '#553322' },
    })
    expect(fillOf(after, 'neck')).toBe('#553322')
    expect(after.nodes.face).toBe(p.nodes.face)
  })

  it('a recolour follows outline strokes, gradient stops and colour keyframes', () => {
    const gradient: Paint = {
      kind: 'linear-gradient',
      from: { x: 0, y: 0 },
      to: { x: 10, y: 0 },
      stops: [
        { offset: 0, color: '#E9A77F', opacity: 1, swatch: 'skin' },
        { offset: 1, color: '#BE795E', opacity: 1, swatch: 'skin.shade' },
      ],
    }
    const p = project(
      [
        shape('face', 'skin', solid('#E9A77F'), stroke('#2B2B2B')),
        shape('arm', null, gradient),
        // same colour as hair, but no reference: left alone
        shape('loose', null, solid('#183E37'), stroke('#2B2B2B')),
      ],
      {
        tracks: [
          {
            id: 't',
            nodeId: 'face',
            property: 'fillColor',
            keyframes: [
              { id: 'k1', time: 0, value: '#e9a77f', easing: { kind: 'linear' } },
              { id: 'k2', time: 500, value: '#ff0000', easing: { kind: 'linear' } },
            ],
          },
        ],
      },
    )
    const editor = editorWith(p)
    editor.document.execute(SetSwatchCommand('outline', '#101030'))
    expect(strokeOf(editor.document.project, 'face')).toBe('#101030')
    expect(strokeOf(editor.document.project, 'loose')).toBe('#2B2B2B')
    editor.document.execute(SetSwatchCommand('skin', '#7fa0e9'))
    const after = editor.document.project
    const stops = (after.nodes.arm.fill as Extract<Paint, { kind: 'linear-gradient' }>).stops
    expect(stops.map((stop) => stop.color)).toEqual(['#7fa0e9', after.swatches![0].tones!.shade])
    expect(after.tracks[0].keyframes.map((key) => key.value)).toEqual(['#7fa0e9', '#ff0000'])
    expect(after.nodes.loose).toBe(editor.document.project.nodes.loose)
    expect(fillOf(after, 'loose')).toBe('#183E37')
  })

  it("a colour set by hand drops the element's swatch reference", () => {
    const gradient: Paint = {
      kind: 'linear-gradient',
      from: { x: 0, y: 0 },
      to: { x: 10, y: 0 },
      stops: [
        { offset: 0, color: '#E9A77F', opacity: 1, swatch: 'skin' },
        { offset: 1, color: '#BE795E', opacity: 1, swatch: 'skin.shade' },
      ],
    }
    const p = project([
      shape('same', 'skin', solid('#E9A77F')),
      shape('other', 'skin', solid('#E9A77F')),
      shape('arm', null, gradient),
    ])
    const editor = editorWith(p)
    // the same colour, written another way: the reference stays
    editor.document.execute(SetNodePropsCommand(['same'], forAll({ fill: solid('#e9a77f') })))
    editor.document.execute(SetNodePropsCommand(['other'], forAll({ fill: solid('#00ff00') })))
    editor.document.execute(
      SetNodePropsCommand(
        ['arm'],
        forAll({
          fill: {
            ...gradient,
            stops: [gradient.stops[0], { ...gradient.stops[1], color: '#000000' }],
          },
        }),
      ),
    )
    let after = editor.document.project
    expect(after.nodes.same.attrs?.['data-gladoffice-swatch']).toBe('skin')
    expect(after.nodes.other.attrs?.['data-gladoffice-swatch']).toBeUndefined()
    const handStops = (after.nodes.arm.fill as Extract<Paint, { kind: 'linear-gradient' }>).stops
    expect(handStops.map((stop) => stop.swatch)).toEqual(['skin', undefined])
    // later swatch changes leave them alone
    editor.document.execute(SetSwatchCommand('skin', '#7fa0e9'))
    after = editor.document.project
    expect(fillOf(after, 'same')).toBe('#7fa0e9')
    expect(fillOf(after, 'other')).toBe('#00ff00')
    const stops = (after.nodes.arm.fill as Extract<Paint, { kind: 'linear-gradient' }>).stops
    expect(stops.map((stop) => stop.color)).toEqual(['#7fa0e9', '#000000'])
  })

  it('swatches survive save and reopen', () => {
    const svg = PERSON.replace(
      '</metadata>',
      '</metadata><defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="10" y2="0"><stop offset="0" stop-color="#E9A77F" data-gladoffice-swatch="skin"/><stop offset="1" stop-color="#BE795E" data-gladoffice-swatch="skin.shade"/></linearGradient></defs><rect id="cheek" x="0" y="0" width="10" height="10" fill="url(#g)"/>',
    )
    const opened = readSvgFile(svg, 'person.svg').project
    const editor = editorWith(opened)
    editor.document.execute(SetSwatchCommand('skin', '#7fa0e9'))
    const changed = editor.document.project
    const text = serializeSvgFile(changed)
    expect(text).toContain('data-gladoffice-swatch="skin.shade"')
    const reopened = readSvgFile(text, 'person.svg')
    expect(reopened.fromMetadata).toBe(true)
    expect(reopened.project.swatches).toEqual(changed.swatches)
    const refs = (p: Project) =>
      // by id: the saved file keeps its nodes in id order
      Object.keys(p.nodes)
        .sort()
        .map((id) => p.nodes[id]!)
        .map((node) => [
          node.attrs?.['data-gladoffice-swatch'],
          node.fill.kind === 'linear-gradient' ? node.fill.stops : node.fill,
        ])
    expect(refs(reopened.project)).toEqual(refs(changed))
    const cheek = Object.values(reopened.project.nodes).find(
      (node) => node.fill.kind === 'linear-gradient',
    )!
    expect((cheek.fill as Extract<Paint, { kind: 'linear-gradient' }>).stops[0]).toMatchObject({
      color: '#7fa0e9',
      swatch: 'skin',
    })
  })
})
