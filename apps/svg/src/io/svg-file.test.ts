// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { bone, group, makeProject, rect } from '../bones/testing'
import { PERSON } from '../library/testing'
import { createDefaultProject, createRect } from '../model/factories'
import { MAX_LEVELS } from '../model/levels'
import type { Project } from '../model/types'
import {
  drawingFromMarkup,
  GLADOFFICE_SVG_NAMESPACE,
  readSvgFile,
  readSvgFileInSlices,
  serializeSvgFile,
} from './svg-file'

/** the saved metadata block, so the rest is the artwork */
const ARTWORK_METADATA =
  /\n *<metadata>\s*<gladoffice:svg [\s\S]*?<\/gladoffice:svg>\s*<\/metadata>/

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
  it('a drawing copied out of a web page, without its namespace, opens with its shapes', () => {
    const text =
      '<!-- an inline <svg> --><svg width="8" height="8"><rect width="8" height="4"/></svg>'
    const { project, warnings } = readSvgFile(text, 'logo.svg')
    expect(Object.values(project.nodes).map((node) => node.type)).toEqual(['rect'])
    expect(warnings).toEqual([])
  })

  it('a drawing copied out of a web page with xlink links it does not declare opens', () => {
    const body =
      '<defs><path id="p" d="M0 0H10V10Z"/></defs><use xlink:href="#p"/><rect width="8" height="4"/></svg>'
    for (const root of ['<svg>', '<svg xmlns="http://www.w3.org/2000/svg">']) {
      const { project } = readSvgFile(root + body, 'logo.svg')
      expect(Object.values(project.nodes).some((node) => node.type === 'rect')).toBe(true)
      const saved = serializeSvgFile(project)
      expect(readSvgFile(saved, 'logo.svg').fromMetadata).toBe(true)
      expect(Object.keys(drawingFromMarkup(root + body, 'Logo').project.nodes)).toHaveLength(
        Object.keys(project.nodes).length,
      )
    }
  })

  it('writes the model as metadata text that needs no XML escaping', () => {
    const project = { ...createDefaultProject(), name: 'A <b> & ]]> </gladoffice:svg>' }
    const text = serializeSvgFile(project)
    const metadata =
      /<metadata>\s*<gladoffice:svg [^>]*>([^<]*)<\/gladoffice:svg>\s*<\/metadata>/.exec(text)
    expect(metadata).not.toBeNull()
    expect(metadata![1]).not.toMatch(/[<>&]/)
    expect(text.indexOf('<metadata>')).toBe(text.indexOf('>') + 4)
    const element = new DOMParser()
      .parseFromString(text, 'image/svg+xml')
      .getElementsByTagNameNS(GLADOFFICE_SVG_NAMESPACE, 'svg')[0]
    expect(element?.hasAttribute('version')).toBe(false)
    expect(readSvgFile(text, 'a.svg')).toMatchObject({ fromMetadata: true, project })
  })

  it("a file that spells out IK's default mix and softness opens from its model and saves without them", () => {
    const project = makeProject({
      bones: [
        bone('thigh', null, 0, 0, 0, 40),
        bone('shin', 'thigh', 40, 0, 0, 40),
        bone('foot', null, 60, 10),
      ],
      nodes: [rect('part', {}, 'shin')],
      ik: [{ id: 'leg', name: 'Leg', boneIds: ['thigh', 'shin'], targetId: 'foot', bend: 1 }],
    })
    const saved = serializeSvgFile(project)
    const spelled = saved.replace(/"bend": ?1/, '$&, "mix": 1, "softness": 0')
    expect(spelled).not.toBe(saved)
    const opened = readSvgFile(spelled, 'a.svg')
    expect(opened).toMatchObject({ fromMetadata: true, warnings: [] })
    expect(serializeSvgFile(opened.project)).toBe(saved)
  })

  it('a saved model whose group contains itself is refused, and opening it ends (review 2026-12-05)', () => {
    const project = makeProject({
      bones: [bone('arm', null, 0, 0, 0, 50)],
      nodes: [group('box', ['part'], {}), rect('part', {}, 'arm')],
      rootIds: ['box'],
    })
    const saved = serializeSvgFile(project)
    const json = /<gladoffice:svg [^>]*>([^<]*)<\/gladoffice:svg>/.exec(saved)![1]!
    const model = JSON.parse(json) as { nodes: Record<string, { children?: string[] }> }
    model.nodes.box!.children = ['part', 'box']
    const text = saved.replace(json, JSON.stringify(model))
    const opened = readSvgFile(text, 'loop.svg')
    // the model is refused; the drawing itself opens as an import
    expect(opened.fromMetadata).toBe(false)
    expect(Object.keys(opened.project.nodes).length).toBeGreaterThan(0)
  })

  it('a newer major opens its drawing alone, read-only with the newer-file notice', () => {
    const text = serializeSvgFile(animated(createDefaultProject())).replace(
      '"schema": 1',
      '"schema": 7',
    )
    const opened = readSvgFile(text, 'future.svg')
    expect(opened).toMatchObject({
      fromMetadata: false,
      newerFormat: { format: 'glad-svg', fileSchema: 7, appSchema: 1 },
    })
    expect(Object.keys(opened.project.nodes).length).toBeGreaterThan(0)
  })

  it('a newer minor whose model cannot be read opens its drawing alone, read-only', () => {
    // a later version's nodes, which this one cannot read
    const text = serializeSvgFile(createDefaultProject())
      .replace('"schema": 1,', '"schema": 1,\n  "minor": 9,')
      .replace('"nodes": {', '"nodes": "in a later layout",\n  "laterNodes": {')
    const opened = readSvgFile(text, 'future.svg')
    expect(opened).toMatchObject({ fromMetadata: false, newer: { schema: 1, minor: 9 } })
    expect(opened.newerFormat).toBeUndefined()
    // a minor-0 model that cannot be read stays an ordinary import, editable and writable
    const broken = readSvgFile(text.replace('  "minor": 9,\n', ''), 'broken.svg')
    expect(broken.newer).toBeUndefined()
  })

  it('opens a newer minor and ignores its unknown fields', () => {
    const project = createDefaultProject()
    const text = serializeSvgFile(project).replace(
      '"schema": 1,',
      '"schema": 1,\n  "minor": 9,\n  "futureSetting": true,',
    )
    const opened = readSvgFile(text, 'future.svg')
    expect(opened).toMatchObject({
      fromMetadata: true,
      newer: { schema: 1, minor: 9 },
      warnings: [],
    })
    expect(opened.project).toEqual(project)
  })

  it('opens a legacy schema 1 drawing', () => {
    const project = createDefaultProject()
    const text = serializeSvgFile(project).replace('  "format": "glad-svg",\n', '')
    const withAttribute = text.replace(
      `${GLADOFFICE_SVG_NAMESPACE}">`,
      `${GLADOFFICE_SVG_NAMESPACE}" version="1">`,
    )
    const withJsonVersion = (svg: string) => svg.replace('"schema": 1,', '"version": 1,')
    for (const legacy of [
      withJsonVersion(text),
      withJsonVersion(withAttribute),
      withAttribute.replace('  "schema": 1,\n', ''),
    ]) {
      const opened = readSvgFile(legacy, 'legacy.svg')
      expect(opened).toMatchObject({ fromMetadata: true, warnings: [] })
      expect(opened.project).toEqual(project)
    }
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

  it('the import parses the markup once', () => {
    const parsed = vi.spyOn(DOMParser.prototype, 'parseFromString')
    readSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><title>Tile</title>' +
        '<g><rect width="4" height="4"/></g></svg>',
      'plain.svg',
    )
    expect(parsed).toHaveBeenCalledTimes(1)
    parsed.mockRestore()
  })

  it('a file read in slices is the same drawing, two at once too, and the page gets turns', async () => {
    const drawing = (size: number) =>
      '<svg xmlns="http://www.w3.org/2000/svg"><style>.a{fill:#123456}</style>' +
      `<g><g><rect class="a" width="${size}" height="4"/><circle r="2"/></g><use href="#x"/></g>` +
      '<clipPath id="c"><rect width="1" height="1"/></clipPath><g clip-path="url(#c)"/></svg>'
    const files = [drawing(4), drawing(5), serializeSvgFile(createDefaultProject()), PERSON]
    const model = ({ project, warnings }: ReturnType<typeof readSvgFile>) =>
      JSON.stringify([{ ...project, id: '' }, warnings])
    const expected = files.map((text) => model(readSvgFile(text, 'a.svg')))
    // every step takes a whole slice
    let now = 0
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 100))
    let reading = true
    let turns = 0
    const turn = () => {
      turns++
      if (reading) setTimeout(turn)
    }
    setTimeout(turn)
    const opened = await Promise.all(files.map((text) => readSvgFileInSlices(text, 'a.svg')))
    reading = false
    clock.mockRestore()
    expect(opened.map(model)).toEqual(expected)
    expect(turns).toBeGreaterThan(1)
    // the copies mounted for measuring are gone
    expect(document.querySelector('svg')).toBeNull()
  })

  it('markup that is not well formed is refused', () => {
    expect(() =>
      readSvgFile('<svg xmlns="http://www.w3.org/2000/svg"><g></svg>', 'cut.svg'),
    ).toThrow(/Unable to import SVG/)
  })

  it('groups nested as deep as an import reads open and save, one more is refused with a sentence', () => {
    // the root and the shape are levels too
    const nested = (groups: number) =>
      `<svg xmlns="http://www.w3.org/2000/svg"><rect/>${'<g>'.repeat(groups)}<rect id="in" width="4" height="4"/>${'</g>'.repeat(groups)}</svg>`
    const { project } = readSvgFile(nested(MAX_LEVELS - 2), 'deep.svg')
    expect(Object.keys(project.nodes)).toHaveLength(MAX_LEVELS)
    // a deeper one saved by an earlier version still opens from its model
    const outer = group('outer', project.rootIds, {})
    const saved = serializeSvgFile({
      ...project,
      nodes: { ...project.nodes, outer },
      rootIds: ['outer'],
    })
    expect(readSvgFile(saved, 'deep.svg')).toMatchObject({
      fromMetadata: true,
      markupDiffers: false,
    })
    for (const groups of [MAX_LEVELS - 1, 2_000])
      expect(() => readSvgFile(nested(groups), 'deep.svg')).toThrow(
        `nested more than ${MAX_LEVELS} levels`,
      )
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
    const artwork = saved.replace(ARTWORK_METADATA, '')
    expect(artwork).toContain('<circle fill="#ff0000" cx="60" cy="60" r="40"/>')
    expect(artwork).not.toMatch(/transform=|opacity=|stroke=|<ellipse|rotate\(0|scale\(1 1\)/)

    // Without the metadata the markup alone reopens as the same drawing.
    const reopened = readSvgFile(artwork, 'dot.svg')
    expect(reopened.fromMetadata).toBe(false)
    const [circle] = Object.values(reopened.project.nodes)
    expect(circle).toMatchObject({ type: 'ellipse', rx: 40, ry: 40, opacity: 1, stroke: null })
    expect(circle!.transform).toMatchObject({ x: 60, y: 60, rotation: 0, scaleX: 1, scaleY: 1 })
    expect(serializeSvgFile(reopened.project).replace(ARTWORK_METADATA, '')).toBe(artwork)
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
    const artwork = serializeSvgFile(project).replace(ARTWORK_METADATA, '')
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
      ARTWORK_METADATA,
      '',
    )
    expect(artwork).toMatch(/<rect fill="#000000" stroke="none"[^>]* id="inner"\/>/)
    expect(artwork).toMatch(/<rect fill="#000000" width="5" height="5" id="outer"\/>/)
  })

  it('a file whose markup differs opens from its model with a notice offering the markup', () => {
    const rect = createRect({ id: 'r', name: 'Box', width: 20, height: 10 })
    const project = animated({
      ...createDefaultProject(),
      nodes: { r: rect },
      rootIds: ['r'],
      tracks: [],
    })
    const saved = serializeSvgFile(project)
    // no digest line that every edit changes (and every git merge would conflict on)
    expect(saved).not.toMatch(/hash=/)

    // Unchanged artwork, even with other line endings or indentation, opens silently.
    const crlf = readSvgFile(saved.replaceAll('\n', '\r\n'), 'box.svg')
    expect(crlf).toMatchObject({ fromMetadata: true, markupDiffers: false })
    expect(readSvgFile(saved.replaceAll('\n  <', '\n<'), 'box.svg').markupDiffers).toBe(false)

    const edited = saved.replace('width="20"', 'width="35"')
    expect(edited).not.toBe(saved)
    const opened = readSvgFile(edited, 'box.svg')
    // the model wins: its animation is never lost
    expect(opened).toMatchObject({ fromMetadata: true, markupDiffers: true, project })
    expect(opened.project.tracks).toHaveLength(1)
    // the markup is one action away
    const markup = opened.importMarkup()
    expect(markup.fromMetadata).toBe(false)
    expect(Object.values(markup.project.nodes).find((node) => node.type === 'rect')).toMatchObject({
      width: 35,
    })
    // saving the model writes its own markup back
    expect(readSvgFile(serializeSvgFile(opened.project), 'box.svg').markupDiffers).toBe(false)
  })

  it('an old file with a matching hash opens from its model, one changed after it with a notice', () => {
    const project = createDefaultProject()
    const artwork =
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="4" height="4"/></svg>'
    const { schema, ...model } = project
    const json = JSON.stringify({ version: schema, ...model })
    const hashOf = (text: string) => {
      let hash = 0x811c9dc5
      for (let i = 0; i < text.length; i += 1)
        hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193)
      return (hash >>> 0).toString(16).padStart(8, '0')
    }
    const old = (hash: string) =>
      artwork.replace(
        '>',
        `><metadata><gladoffice:svg xmlns:gladoffice="${GLADOFFICE_SVG_NAMESPACE}" version="1" hash="${hash}">${json}</gladoffice:svg></metadata>`,
      )
    expect(readSvgFile(old(hashOf(artwork)), 'old.svg')).toMatchObject({
      fromMetadata: true,
      markupDiffers: false,
      project,
    })
    expect(readSvgFile(old('00000000'), 'old.svg')).toMatchObject({
      fromMetadata: true,
      markupDiffers: true,
      project,
    })
  })

  it('the same project saves to the same bytes whatever its key order', () => {
    const project = animated(createDefaultProject())
    const reordered = JSON.parse(
      JSON.stringify(project, (_key, value: unknown) =>
        value && typeof value === 'object' && !Array.isArray(value)
          ? Object.fromEntries(Object.entries(value).reverse())
          : value,
      ),
    ) as Project
    const saved = serializeSvgFile(project)
    expect(serializeSvgFile(reordered)).toBe(saved)
    expect(saved.endsWith('</svg>\n')).toBe(true)
    expect(saved).not.toMatch(/[ \t]$|\r/m)
    expect(saved).toContain('\n  "nodes": {\n')
  })

  it('writes format and schema first in the model JSON', () => {
    const saved = serializeSvgFile(createDefaultProject())
    const lines = saved.split('\n')
    expect(lines[1]).toBe('  <metadata>')
    expect(lines[2]).toBe(`    <gladoffice:svg xmlns:gladoffice="${GLADOFFICE_SVG_NAMESPACE}">`)
    expect(lines[3]).toBe('{')
    expect(lines[4]).toBe('  "format": "glad-svg",')
    expect(lines[5]).toBe('  "schema": 1,')
    expect(lines[6]).toMatch(/^ {2}"id":/)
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
