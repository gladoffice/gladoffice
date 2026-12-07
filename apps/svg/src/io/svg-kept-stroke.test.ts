// SPDX-License-Identifier: Apache-2.0
// A layer's own kept stroke paint is a normal stroke whose paint string is kept: its width,
// cap, join and dash are read, edited and written as any stroke's (docs/spec/svg-editor.md,
// Kept paints).
import { describe, expect, it } from 'vitest'
import { applySvgOpsWith } from '../agent/svg-ops'
import { shapeAttributes } from '../components/CanvasStage/scene'
import { drawnMarkers } from '../model/markers'
import type { Project, Stroke } from '../model/types'
import { forAll, SetNodePropsCommand } from '../store/commands'
import { Editor } from '../store/editor.svelte'
import { copySelection, pasteClipboard } from '../store/editor-actions'
import { UngroupCommand } from '../store/structure-commands'
import { SetKeyframeCommand } from '../store/track-commands'
import { exportStaticSvg } from './svg-export'
import { readSvgFile, serializeSvgFile } from './svg-file'
import { importSvg } from './svg-import'

const PARTS = [
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'stroke-dashoffset',
]

const PAINTS = ['url(#dots)', 'context-stroke', 'currentColor']

function svg(body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
    <defs><pattern id="dots" width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1"/></pattern></defs>
    ${body}
  </svg>`
}

/** The stroke attributes of the exported element with `id`. */
function exportedStroke(project: Project, id: string): Record<string, string> {
  const markup = exportStaticSvg(project)
  const element = new DOMParser().parseFromString(markup, 'image/svg+xml').getElementById(id)
  if (!element) throw new Error(`no #${id} in the export`)
  return Object.fromEntries(
    PARTS.filter((name) => element.hasAttribute(name)).map((name) => [
      name,
      element.getAttribute(name)!,
    ]),
  )
}

/** A stroke edit as Properties sends it: the layer's stroke with one change. */
function editStroke(project: Project, change: Partial<Stroke>): Project {
  const stroke = project.nodes.p!.stroke!
  return SetNodePropsCommand(['p'], forAll({ stroke: { ...stroke, ...change } })).apply(project)
}

function setStyle(project: Project, stroke: unknown): Project {
  const result = applySvgOpsWith(project, [{ op: 'setStyle', ids: ['p'], stroke }])
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result.project
}

const SHAPE = `<path id="p" d="M0 0 L50 50" stroke-width="5" stroke-linecap="round" stroke-dasharray="4 2" style="stroke-linejoin:bevel;stroke-dashoffset:1"`

describe('a kept stroke paint is a normal stroke whose paint is kept', () => {
  it('an unedited save writes the stroke parts as for a black stroke', () => {
    const black = exportedStroke(importSvg(svg(`${SHAPE} stroke="black"/>`)).project, 'p')
    expect(black).toMatchObject({ 'stroke-width': '5', 'stroke-linejoin': 'bevel' })
    for (const paint of PAINTS) {
      const { project } = importSvg(svg(`${SHAPE} stroke="${paint}"/>`))
      expect(exportedStroke(project, 'p'), paint).toEqual({ ...black, stroke: paint })
      // Properties sees the stroke, paint none
      expect(project.nodes.p!.stroke, paint).toEqual({
        ...importSvg(svg(`${SHAPE} stroke="black"/>`)).project.nodes.p!.stroke,
        paint: { kind: 'none' },
      })
      // the canvas draws the kept paint with those parts
      expect(shapeAttributes(project.nodes.p!), paint).toMatchObject({
        stroke: paint,
        'stroke-width': 5,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'bevel',
        'stroke-dasharray': '4 2',
        'stroke-dashoffset': 1,
      })
    }
  })

  it('an edit of other things keeps the kept paint and the parts', () => {
    const { project } = importSvg(svg(`${SHAPE} stroke="url(#dots)"/>`))
    const before = exportedStroke(project, 'p')
    const edited = SetNodePropsCommand(
      ['p'],
      forAll({
        opacity: 0.5,
        fill: { kind: 'solid', color: '#ff0000' },
        transform: { x: 3 },
      }),
    ).apply(project)
    expect(exportedStroke(edited, 'p')).toEqual(before)
  })

  it('an edit of one part keeps the kept paint and the other parts', () => {
    const { project } = importSvg(svg(`${SHAPE} stroke="context-stroke"/>`))
    const before = exportedStroke(project, 'p')
    expect(exportedStroke(editStroke(project, { width: 7 }), 'p')).toEqual({
      ...before,
      'stroke-width': '7',
    })
    expect(exportedStroke(setStyle(project, { cap: 'square' }), 'p')).toEqual({
      ...before,
      'stroke-linecap': 'square',
    })
  })

  it('a new paint, None or no stroke drops the kept paint as for any stroke', () => {
    const { project } = importSvg(svg(`${SHAPE} stroke="currentColor"/>`))
    const solid = editStroke(project, { paint: { kind: 'solid', color: '#112233' } })
    expect(solid.nodes.p!.attrs?.stroke).toBeUndefined()
    expect(exportedStroke(solid, 'p')).toMatchObject({ stroke: '#112233', 'stroke-width': '5' })
    expect(exportedStroke(setStyle(project, { paint: '#112233' }), 'p').stroke).toBe('#112233')
    // None in the stroke picker: the stroke stays, with no paint
    const none = editStroke(project, { paint: { kind: 'none' } })
    expect(none.nodes.p!.attrs?.stroke).toBeUndefined()
    expect(exportedStroke(none, 'p').stroke ?? 'none').toBe('none')
    for (const removed of [
      SetNodePropsCommand(['p'], forAll({ stroke: null })).apply(project),
      setStyle(project, 'none'),
    ]) {
      expect(removed.nodes.p!.attrs?.stroke).toBeUndefined()
      expect(exportedStroke(removed, 'p')).toEqual({})
    }
  })

  it('a kept stroke paint draws no editor marker, as before', () => {
    const { project } = importSvg(
      svg(`<defs><marker id="m" data-gladoffice-marker="triangle" markerUnits="strokeWidth" markerWidth="4" markerHeight="4" viewBox="-5 -5 10 10" orient="auto"><path d="M-4 -4 L4 0 L-4 4 Z" fill="transparent"/></marker></defs>
        <path id="p" d="M0 5h50" stroke="currentColor" color="transparent" stroke-width="8" marker-end="url(#m)"/>`),
    )
    expect(drawnMarkers(project.nodes.p!)).toEqual({})
    expect(exportStaticSvg(project)).not.toContain('marker-end-1')
  })

  it('copy, paste, a keyed width, undo and redo keep the paint and the width', () => {
    const { project } = importSvg(svg(`${SHAPE} stroke="url(#dots)"/>`))
    const editor = new Editor({ project })
    editor.selection.select(['p'])
    copySelection(editor)
    pasteClipboard(editor)
    const [copy] = editor.selection.selectedIds
    editor.document.execute(SetKeyframeCommand(copy!, 'strokeWidth', 0, 9))
    editor.document.execute(SetKeyframeCommand(copy!, 'strokeWidth', 1000, 3))
    editor.document.undo()
    editor.document.undo()
    editor.document.redo()
    editor.document.redo()
    const reopened = readSvgFile(serializeSvgFile(editor.document.project), 'a.svg').project
    const node = Object.values(reopened.nodes).find(
      (item) => item.id !== 'p' && item.attrs?.stroke !== undefined,
    )!
    expect(node.attrs?.stroke).toBe('url(#dots)')
    const track = reopened.tracks.find(
      (item) => item.nodeId === node.id && item.property === 'strokeWidth',
    )!
    expect(track.keyframes.map((key) => key.value)).toEqual([9, 3])
  })
})

describe('an inherited kept paint is the layer’s own (Kept paints, Inheritance)', () => {
  const attributesOf = (project: Project, id: string) => {
    const markup = exportStaticSvg(project)
    const element = new DOMParser().parseFromString(markup, 'image/svg+xml').getElementById(id)
    if (!element) throw new Error(`no #${id} in the export`)
    return Object.fromEntries([...element.attributes].map((item) => [item.name, item.value]))
  }

  it('a child inheriting a kept stroke gets no stroke="none"', () => {
    for (const paint of PAINTS) {
      const { project } = importSvg(
        svg(`<g stroke="${paint}" stroke-width="3"><path id="p" d="M0 0H9"/></g>`),
      )
      expect(attributesOf(project, 'p'), paint).toMatchObject({
        stroke: paint,
        'stroke-width': '3',
      })
    }
    const { project } = importSvg(svg(`<g fill="url(#dots)"><path id="p" d="M0 0H9V9Z"/></g>`))
    expect(attributesOf(project, 'p').fill).toBe('url(#dots)')
  })

  it('a group that sets only stroke parts keeps them', () => {
    const { project } = importSvg(
      svg(`<g id="g" stroke-width="5" stroke-dasharray="4 2" stroke-linecap="round">
        <path id="p" d="M0 0H9" stroke="red"/><text stroke="blue">x<tspan dx="1">y</tspan></text>
        <path id="solid" d="M0 0H9" stroke="red" stroke-dasharray="none"/>
      </g>`),
    )
    expect(attributesOf(project, 'g')).toMatchObject({
      stroke: 'none',
      'stroke-width': '5',
      'stroke-dasharray': '4 2',
      'stroke-linecap': 'round',
    })
    expect(attributesOf(project, 'p')).toMatchObject({ stroke: '#ff0000', 'stroke-width': '5' })
    // a child's own reset stays, or it would take the group's dash
    expect(attributesOf(project, 'solid')['stroke-dasharray']).toBe('none')
  })

  it('a layer leaving its group takes the kept paint it inherited', () => {
    const { project } = importSvg(
      svg(`<g id="g" color="red" stroke="currentColor"><path id="p" d="M0 0H9"/></g>
        <g id="h" color="blue"><path id="q" d="M0 0H9" fill="currentColor"/></g>`),
    )
    const ungrouped = UngroupCommand(['g', 'h']).apply(project)
    expect(ungrouped.nodes.g).toBeUndefined()
    expect(attributesOf(ungrouped, 'p')).toMatchObject({ stroke: 'currentColor', color: 'red' })
    expect(attributesOf(ungrouped, 'q')).toMatchObject({ fill: 'currentColor', color: 'blue' })
  })
})
