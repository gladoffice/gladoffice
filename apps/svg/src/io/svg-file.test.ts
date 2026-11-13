// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { bone, makeProject, rect } from '../bones/testing'
import { createDefaultProject, createRect } from '../model/factories'
import type { Project } from '../model/types'
import { GLADOFFICE_SVG_NAMESPACE, readSvgFile, serializeSvgFile } from './svg-file'

function animated(project: Project): Project {
  return {
    ...project,
    tracks: [
      {
        id: 'fade',
        nodeId: project.rootIds[0]!,
        property: 'opacity',
        keyframes: [
          { id: 'a', time: 0, value: 1, easing: { kind: 'linear' } },
          { id: 'b', time: 1000, value: 0, easing: { kind: 'preset', name: 'easeInOutCubic' } },
        ],
      },
    ],
  }
}

describe('SVG file format', () => {
  it('writes the model as metadata text that needs no XML escaping', () => {
    const project = { ...createDefaultProject(), name: 'A <b> & ]]> </gladoffice:svg>' }
    const text = serializeSvgFile(project)
    const metadata = /<metadata><gladoffice:svg [^>]*>([^<]*)<\/gladoffice:svg><\/metadata>/.exec(
      text,
    )
    expect(metadata).not.toBeNull()
    expect(metadata![1]).not.toMatch(/[<>&]/)
    expect(text.indexOf('<metadata>')).toBe(text.indexOf('>') + 1)
    const element = new DOMParser()
      .parseFromString(text, 'image/svg+xml')
      .getElementsByTagNameNS(GLADOFFICE_SVG_NAMESPACE, 'svg')[0]
    expect(element?.getAttribute('version')).toBe('1')
    expect(readSvgFile(text, 'a.svg')).toMatchObject({ fromMetadata: true, project })
  })

  it('is static without tracks and animated through CSS with them', () => {
    const project = createDefaultProject()
    expect(serializeSvgFile(project)).not.toContain('@keyframes')
    expect(serializeSvgFile(animated(project))).toContain('@keyframes')
  })

  it('a drawing with Loop off saves an animation that plays once and holds its end', () => {
    const looping = serializeSvgFile(animated(createDefaultProject()))
    expect(looping).toContain('animation-iteration-count:infinite;')
    const once = { ...animated(createDefaultProject()), loop: false }
    const text = serializeSvgFile(once)
    expect(text).toContain('animation-iteration-count:1;')
    expect(text).toContain('animation-fill-mode:forwards;')
    expect(text).not.toContain('infinite')
    // the setting is part of the model and round-trips; absent means loop
    expect(readSvgFile(text, 'once.svg')).toMatchObject({
      fromMetadata: true,
      project: { loop: false },
    })
    expect(readSvgFile(looping, 'loop.svg').project.loop).toBeUndefined()
  })

  it('imports the drawing when the metadata cannot be read, without keeping it', () => {
    const text = serializeSvgFile(createDefaultProject()).replace(
      /(<gladoffice:svg [^>]*>)[^<]*/,
      '$1{"not":"a project"}',
    )
    const opened = readSvgFile(text, 'broken.svg')
    expect(opened.fromMetadata).toBe(false)
    expect(Object.keys(opened.project.nodes).length).toBeGreaterThan(0)
    expect(
      readSvgFile(serializeSvgFile(opened.project), 'broken.svg').project.preserved?.head.join(''),
    ).not.toContain(GLADOFFICE_SVG_NAMESPACE)
  })

  it('imports an SVG from elsewhere', () => {
    const opened = readSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="4" height="4"/></svg>',
      'plain.svg',
    )
    expect(opened.fromMetadata).toBe(false)
    expect(opened.project.rootIds).toHaveLength(1)
  })

  it('a circle round-trips as a circle with no identity transforms', () => {
    const source =
      '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120">' +
      '<circle cx="60" cy="60" r="40" fill="#ff0000"/></svg>'
    const saved = serializeSvgFile(readSvgFile(source, 'dot.svg').project)
    const artwork = saved.replace(/<metadata>.*<\/metadata>/, '')
    expect(artwork).toContain('<circle fill="#ff0000" cx="60" cy="60" r="40"/>')
    expect(artwork).not.toMatch(/transform=|opacity=|stroke=|<ellipse|rotate\(0|scale\(1 1\)/)

    // Without the metadata the markup alone reopens as the same drawing.
    const reopened = readSvgFile(artwork, 'dot.svg')
    expect(reopened.fromMetadata).toBe(false)
    const [circle] = Object.values(reopened.project.nodes)
    expect(circle).toMatchObject({ type: 'ellipse', rx: 40, ry: 40, opacity: 1, stroke: null })
    expect(circle!.transform).toMatchObject({ x: 60, y: 60, rotation: 0, scaleX: 1, scaleY: 1 })
    expect(serializeSvgFile(reopened.project).replace(/<metadata>.*<\/metadata>/, '')).toBe(artwork)
  })

  it('writes the shortest transform and reads its anchor back', () => {
    const rect = createRect({
      id: 'r',
      name: 'Card',
      width: 20,
      height: 10,
      transform: { x: 5, y: 6, rotation: 30, scaleX: 2, scaleY: 2, anchorX: 10, anchorY: 5 },
    })
    const project: Project = {
      ...createDefaultProject(),
      nodes: { r: rect },
      rootIds: ['r'],
      tracks: [],
    }
    const artwork = serializeSvgFile(project).replace(/<metadata>.*<\/metadata>/, '')
    expect(artwork).toContain(
      'transform="translate(15 11) rotate(30) scale(2 2) translate(-10 -5)"',
    )
    const [reopened] = Object.values(readSvgFile(artwork, 'card.svg').project.nodes)
    expect(reopened!.transform).toEqual(rect.transform)

    const nearlyPlain = createRect({
      id: 'n',
      width: 20,
      height: 10,
      transform: {
        x: 5,
        y: 6,
        rotation: 1e-9,
        scaleX: 0.9999999999,
        scaleY: 1,
        anchorX: 10,
        anchorY: 5,
      },
    })
    const plain = { ...project, nodes: { n: nearlyPlain }, rootIds: ['n'] }
    expect(serializeSvgFile(plain)).toContain('transform="translate(5 6)"')
  })

  it('keeps stroke="none" only where an ancestor sets a stroke', () => {
    const source =
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
      '<g stroke="#00ff00"><rect id="inner" width="5" height="5" stroke="none"/></g>' +
      '<rect id="outer" width="5" height="5"/></svg>'
    const artwork = serializeSvgFile(readSvgFile(source, 'strokes.svg').project).replace(
      /<metadata>.*<\/metadata>/,
      '',
    )
    expect(artwork).toMatch(/<rect fill="#000000" stroke="none"[^>]* id="inner"\/>/)
    expect(artwork).toMatch(/<rect fill="#000000" width="5" height="5" id="outer"\/>/)
  })

  it('an svg edited outside the editor opens from its markup, not stale metadata', () => {
    const rect = createRect({ id: 'r', name: 'Box', width: 20, height: 10 })
    const project = animated({
      ...createDefaultProject(),
      nodes: { r: rect },
      rootIds: ['r'],
      tracks: [],
    })
    const saved = serializeSvgFile(project)
    expect(saved).toMatch(/<gladoffice:svg [^>]*hash="[0-9a-f]+"/)

    // Unchanged artwork, even with other line endings, still opens from the metadata.
    expect(saved).toContain('\n')
    expect(readSvgFile(saved.replaceAll('\n', '\r\n'), 'box.svg').fromMetadata).toBe(true)

    const edited = saved.replace('width="20"', 'width="35"')
    expect(edited).not.toBe(saved)
    const opened = readSvgFile(edited, 'box.svg')
    expect(opened.fromMetadata).toBe(false)
    expect(Object.values(opened.project.nodes).find((node) => node.type === 'rect')).toMatchObject({
      width: 35,
    })
    expect(opened.project.tracks).toEqual([])
    expect(opened.warnings).toContainEqual({ key: 'io.svg.changedOutside' })
    // The stale model is gone: saving again does not bring it back.
    expect(serializeSvgFile(opened.project)).not.toContain('"fade"')
  })

  it('a file saved before the artwork hash existed still opens from its metadata', () => {
    const project = createDefaultProject()
    const legacy = serializeSvgFile(project).replace(/ hash="[^"]*"/, '')
    expect(readSvgFile(legacy, 'old.svg')).toMatchObject({ fromMetadata: true, project })
  })

  it('a document with attached parts and no tracks saves its bone wrappers and reopens with its bones', () => {
    const project = makeProject({
      bones: [bone('hip', null, 100, 100, 15, 0)],
      nodes: [rect('torso', { x: 80, y: 60 }, 'hip')],
    })
    const text = serializeSvgFile(project)
    expect(text).toContain('class="b-hip" data-gladoffice-bone="hip"')
    expect(text).toContain(
      '.b-hip{transform-box:view-box;transform-origin:0 0;transform:translate(100px, 100px) rotate(15deg);}',
    )
    expect(readSvgFile(text, 'rig.svg')).toMatchObject({ fromMetadata: true, project })
  })
})
