// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createDefaultProject, createForeign, createRect } from '../model/factories'
import type { Project } from '../model/types'
import { deserializeProject, serializeProject } from './project-file'

describe('project files', () => {
  it('serializes and restores a complete versioned project', () => {
    const project = createDefaultProject()
    const serialized = serializeProject(project)
    const restored = deserializeProject(serialized)
    expect(restored.warnings).toEqual([])
    expect(JSON.parse(serializeProject(restored.project))).toEqual(JSON.parse(serialized))
  })

  it('drops and warns for unknown fields', () => {
    const project = createDefaultProject()
    const value = JSON.parse(serializeProject(project)) as Record<string, unknown>
    value.futureProjectSetting = true
    const nodes = value.nodes as Record<string, Record<string, unknown>>
    nodes[project.rootIds[0]].futureNodeSetting = 'future'

    const restored = deserializeProject(JSON.stringify(value))
    expect(restored.warnings).toHaveLength(2)
    expect(restored.warnings.every((warning) => warning.includes('Ignored unknown field'))).toBe(
      true,
    )
    expect('futureProjectSetting' in restored.project).toBe(false)
    expect('futureNodeSetting' in restored.project.nodes[project.rootIds[0]]).toBe(false)
  })

  it('loads a v1 file that has none of the new fields', () => {
    const legacy = {
      version: 1,
      id: 'legacy',
      name: 'Legacy',
      width: 320,
      height: 240,
      background: '#ffffff',
      fps: 30,
      duration: 2000,
      nodes: {
        box: {
          id: 'box',
          type: 'rect',
          name: 'Box',
          visible: true,
          locked: false,
          opacity: 1,
          transform: { x: 1, y: 2, rotation: 3, scaleX: 1, scaleY: 1, anchorX: 0, anchorY: 0 },
          fill: { kind: 'solid', color: '#123456' },
          stroke: null,
          width: 10,
          height: 20,
          rx: 0,
        },
      },
      rootIds: ['box'],
      tracks: [],
    }

    const restored = deserializeProject(JSON.stringify(legacy))
    expect(restored.warnings).toEqual([])
    expect(restored.project).toEqual(legacy)
    expect('skewX' in restored.project.nodes.box.transform).toBe(false)
    expect('preserved' in restored.project).toBe(false)
  })

  it('round-trips skew, preserved attributes, foreign nodes and the preserved document', () => {
    const rect = createRect({
      id: 'rect',
      name: 'Skewed',
      transform: { x: 10, y: 20, skewX: 26.5651 },
      attrs: { id: 'special', 'clip-path': 'url(#clipA)' },
      preservedChildren: '<title>Kept</title>',
    })
    const foreign = createForeign({
      id: 'use',
      name: 'Reused',
      tag: 'use',
      markup: '<use href="#special" x="50"/>',
      bbox: { x: 1, y: 2, width: 30, height: 40 },
    })
    const project: Project = {
      version: 1,
      id: 'preserved',
      name: 'Preserved',
      width: 200,
      height: 100,
      background: '#ffffff',
      fps: 30,
      duration: 1000,
      nodes: { [rect.id]: rect, [foreign.id]: foreign },
      rootIds: [rect.id, foreign.id],
      tracks: [],
      preserved: {
        rootAttributes: { 'xmlns:inkscape': 'http://www.inkscape.org/namespaces/inkscape' },
        head: ['<title>Doc</title>', '<metadata>x</metadata>'],
        defs: '<clipPath id="clipA"><rect width="5" height="5"/></clipPath>',
      },
    }

    const restored = deserializeProject(serializeProject(project))
    expect(restored.warnings).toEqual([])
    expect(restored.project).toEqual(project)
  })

  it('rejects malformed new fields', () => {
    const base = JSON.parse(serializeProject(createDefaultProject())) as Record<string, unknown>
    const nodes = base.nodes as Record<string, Record<string, unknown>>
    const firstId = (base.rootIds as string[])[0]
    const withNode = (patch: Record<string, unknown>) =>
      JSON.stringify({
        ...base,
        nodes: { ...nodes, [firstId]: { ...nodes[firstId], ...patch } },
      })

    expect(() => deserializeProject(withNode({ attrs: { id: 4 } }))).toThrow(
      /attrs.id must be a string/,
    )
    expect(() => deserializeProject(withNode({ preservedChildren: 12 }))).toThrow(
      /preservedChildren must be a string/,
    )
    expect(() =>
      deserializeProject(
        withNode({ transform: { ...(nodes[firstId].transform as object), skewX: 'a' } }),
      ),
    ).toThrow(/skewX must be a finite number/)
    expect(() =>
      deserializeProject(
        JSON.stringify({
          ...base,
          nodes: {
            ...nodes,
            foreign: {
              id: 'foreign',
              type: 'foreign',
              name: 'Foreign',
              visible: true,
              locked: false,
              opacity: 1,
              transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, anchorX: 0, anchorY: 0 },
              fill: { kind: 'none' },
              stroke: null,
              tag: 'use',
              bbox: null,
            },
          },
          rootIds: [...(base.rootIds as string[]), 'foreign'],
        }),
      ),
    ).toThrow(/markup must be a string/)
    expect(() =>
      deserializeProject(
        JSON.stringify({
          ...base,
          nodes: {
            ...nodes,
            foreign: {
              id: 'foreign',
              type: 'foreign',
              name: 'Foreign',
              visible: true,
              locked: false,
              opacity: 1,
              transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, anchorX: 0, anchorY: 0 },
              fill: { kind: 'none' },
              stroke: null,
              tag: 'use',
              markup: '<use/>',
              bbox: { x: 0, y: 0, height: 4 },
            },
          },
          rootIds: [...(base.rootIds as string[]), 'foreign'],
        }),
      ),
    ).toThrow(/bbox.width must be a finite number/)
    expect(() =>
      deserializeProject(
        JSON.stringify({ ...base, preserved: { rootAttributes: {}, head: 'x', defs: '' } }),
      ),
    ).toThrow(/preserved.head must be an array/)
  })

  it('sanitises markup and preserved definitions on load', () => {
    const project = createDefaultProject()
    const foreign = createForeign({
      id: 'foreign',
      name: 'Foreign',
      tag: 'g',
      markup: '<g onclick="alert(1)"><script>alert(2)</script><rect width="2" height="2"/></g>',
    })
    const hostile: Project = {
      ...project,
      nodes: { ...project.nodes, [foreign.id]: foreign },
      rootIds: [...project.rootIds, foreign.id],
      preserved: {
        rootAttributes: {},
        head: ['<script>keep()</script>'],
        defs: '<clipPath id="c" onload="alert(3)"><rect width="1" height="1"/></clipPath>',
      },
    }

    const restored = deserializeProject(serializeProject(hostile))
    const loaded = restored.project.nodes.foreign
    expect(loaded.type === 'foreign' && loaded.markup).not.toContain('script')
    expect(loaded.type === 'foreign' && loaded.markup).not.toContain('onclick')
    expect(restored.project.preserved?.defs).not.toContain('onload')
    // preserved.head is never rendered, so it keeps its script.
    expect(restored.project.preserved?.head).toEqual(['<script>keep()</script>'])
    expect(
      restored.warningMessages.filter((message) => message.key === 'io.svg.scriptStripped'),
    ).toHaveLength(2)
  })

  it('drops unsafe attrs entries on load', () => {
    const project = createDefaultProject()
    const rect = createRect({
      id: 'rect',
      name: 'Rect',
      attrs: {
        id: 'kept',
        onclick: 'alert(1)',
        ONLOAD: 'alert(2)',
        'xlink:href': 'java\nscript:alert(3)',
        href: '#safe',
      },
    })
    const hostile: Project = {
      ...project,
      nodes: { ...project.nodes, [rect.id]: rect },
      rootIds: [...project.rootIds, rect.id],
    }

    const restored = deserializeProject(serializeProject(hostile))
    expect(restored.project.nodes.rect.attrs).toEqual({ id: 'kept', href: '#safe' })
    expect(
      restored.warningMessages.filter((message) => message.key === 'io.svg.scriptStripped'),
    ).toHaveLength(1)
  })

  it('throws friendly errors for corrupt JSON and wrong shapes', () => {
    expect(() => deserializeProject('{broken')).toThrow(
      'Unable to open project: the file is not valid JSON.',
    )
    expect(() => deserializeProject('[]')).toThrow(/Unable to open project/)
    expect(() => deserializeProject('{"version":2}')).toThrow(/version/)
    expect(() => deserializeProject('{"version":1}')).toThrow(/Unable to open project/)
  })
})
