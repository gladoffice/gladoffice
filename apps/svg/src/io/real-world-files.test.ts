// SPDX-License-Identifier: Apache-2.0
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { mountEditor } from '../index'
import type { Project } from '../model/types'
import figma from './__fixtures__/figma-style.svg?raw'
import illustrator from './__fixtures__/illustrator-style.svg?raw'
import inkscape from './__fixtures__/inkscape-sample.svg?raw'
import smil from './__fixtures__/smil.svg?raw'
import textTspan from './__fixtures__/text-tspan.svg?raw'
import useSymbol from './__fixtures__/use-symbol.svg?raw'
import { readSvgFile, serializeSvgFile } from './svg-file'

interface Fixture {
  name: string
  text: string
  /** The `id` of the shape the one small edit moves. */
  moved: string
  /** Markup the editor does not model that must survive the edit. */
  kept: string[]
}

const FIXTURES: Fixture[] = [
  {
    name: 'inkscape-sample.svg',
    text: inkscape,
    moved: 'special',
    kept: [
      'xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.0.dtd"',
      '<sodipodi:namedview',
      'inkscape:label="Layer 1"',
      'inkscape:groupmode="layer"',
      'clip-path="url(#clipA)"',
      // the plain blur became the layer's own (docs/spec/svg-effects.md, Filters)
      '<feGaussianBlur stdDeviation="1.5"/>',
      '<rdf:RDF',
    ],
  },
  {
    name: 'figma-style.svg',
    text: figma,
    moved: 'Card',
    kept: [
      // the frame's clip became a clipping group (docs/spec/svg-effects.md, Clipping)
      'clip-path="url(#clip-1)"',
      'mask="url(#mask0_12_7)"',
      'style="mask-type:alpha"',
      'maskUnits="userSpaceOnUse"',
      'fill-rule="evenodd"',
      'clip-rule="evenodd"',
      '<clipPath id="clip-1"><rect width="240" height="160"/></clipPath>',
    ],
  },
  {
    name: 'illustrator-style.svg',
    text: illustrator,
    moved: 'Base',
    // The class rules become presentation attributes (the classes stay), so an edited
    // fill is not overridden by the old rule; the emptied stylesheet is not written.
    kept: [
      'class="st0" fill="#e30613"',
      'class="st1" fill="none" stroke="#1d1d1b" stroke-width="4"',
      'stroke-miterlimit="10"',
      'class="st2" fill="#ffdd00"',
      'xml:space="preserve"',
    ],
  },
  {
    name: 'use-symbol.svg',
    text: useSymbol,
    moved: 'frame',
    kept: [
      '<symbol id="star" viewBox="0 0 20 20">',
      'xlink:href="#star"',
      'href="#star"',
      'href="#spot"',
    ],
  },
  {
    name: 'text-tspan.svg',
    text: textTspan,
    moved: 'rule',
    kept: ['<tspan x="20" dy="18" font-style="italic">', '<tspan fill="#cc0000">line</tspan>'],
  },
  {
    name: 'smil.svg',
    text: smil,
    moved: 'still',
    kept: [
      '<animate attributeName="r" values="20;30;20" dur="2s" repeatCount="indefinite"/>',
      '<animateTransform attributeName="transform" type="rotate"',
    ],
  },
]

/**
 * Source ids the saved file does not keep yet: the Inkscape `<defs>` and `<style>`
 * containers (rewritten by the editor) and a gradient the model took over
 * (written under a new id), and a filter and a clip the model took over (svg-effects.md).
 * See the todos below. The Inkscape Dublin Core `<metadata>` became the drawing's info and
 * is written anew from it (svg-editor.md, File format, Info).
 */
const UNKEPT_IDS = new Set(['defs1', 'style1', 'gradA', 'blurA', 'clip0_12_7', 'metadata1'])

/** The saved file without the editor's metadata: what other apps see. */
function artwork(project: Project): string {
  return serializeSvgFile(project).replace(
    /\n *<metadata>\s*<gladoffice:svg [\s\S]*?<\/gladoffice:svg>\s*<\/metadata>/,
    '',
  )
}

function moved(project: Project, elementId: string, dx: number): Project {
  const node = Object.values(project.nodes).find((candidate) => candidate.attrs?.id === elementId)
  if (!node) throw new Error(`No node with the id ${elementId}`)
  const transform = { ...node.transform, x: node.transform.x + dx }
  return { ...project, nodes: { ...project.nodes, [node.id]: { ...node, transform } } }
}

function elements(markup: string): Element[] {
  const document = new DOMParser().parseFromString(markup, 'image/svg+xml')
  expect(document.querySelector('parsererror')).toBeNull()
  return [...document.documentElement.querySelectorAll('*')]
}

/** An element's own start tag, children left out, attributes in a stable order. */
function startTag(element: Element): string {
  const attributes = [...element.attributes]
    .map((attribute) => `${attribute.name}="${attribute.value}"`)
    .sort()
  return `<${element.tagName} ${attributes.join(' ')}>`
}

function tagCounts(markup: string): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const element of elements(markup))
    counts[element.tagName] = (counts[element.tagName] ?? 0) + 1
  return counts
}

function file(name: string, text: string): OfficeFile {
  return {
    id: name,
    name,
    bytes: new TextEncoder().encode(text),
    mimeType: 'image/svg+xml',
    lastModified: 1,
  }
}

function context(opened: OfficeFile): EditorContext {
  return {
    file: opened,
    lang: 'en',
    platform: {} as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
  }
}

afterEach(() => document.body.replaceChildren())

describe.each(FIXTURES)('a real-world file: $name', ({ name, text, moved: movedId, kept }) => {
  // The first mount loads the whole editor, which is slow on a busy machine.
  it('opens and saves without edits as its original bytes', { timeout: 30_000 }, async () => {
    const original = file(name, text)
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, context(original))
    flushSync()
    const saved = await handle.save()
    expect(saved).toEqual({ ...original, rev: 0 })
    expect(saved.bytes).toBe(original.bytes)
    expect(new TextDecoder().decode(saved.bytes)).toBe(text)
    handle.dispose()
  })

  it('keeps what the editor does not model after moving one shape', () => {
    const project = readSvgFile(text, name).project
    const before = artwork(project)
    const edited = moved(project, movedId, 10)
    const after = artwork(edited)
    // the file is laid out one element per line; the kept markup is compared without it
    const flat = after.replace(/>\n\s*</g, '><')
    for (const markup of kept) expect(flat).toContain(markup)
    // Every element of the source is still there, under its own id.
    expect(tagCounts(after)).toEqual(tagCounts(before))
    const sourceIds = elements(text)
      .filter((element) => element.id && !UNKEPT_IDS.has(element.id))
      .map((element) => `${element.localName}#${element.id}`)
    const savedIds = new Set(elements(after).map((element) => `${element.localName}#${element.id}`))
    expect(sourceIds.filter((id) => !savedIds.has(id))).toEqual([])

    // Only the moved shape changed; everything else is written exactly as before.
    const beforeElements = elements(before)
    const afterElements = elements(after)
    expect(afterElements).toHaveLength(beforeElements.length)
    const changed = afterElements
      .map((element, index) => [startTag(beforeElements[index]!), startTag(element)] as const)
      .filter(([left, right]) => left !== right)
    expect(changed).toHaveLength(1)
    expect(changed[0]![1]).toContain(`id="${movedId}"`)

    // The saved file reopens as it was saved, and its markup alone imports as the same drawing.
    const saved = serializeSvgFile(edited)
    const reopened = readSvgFile(saved, name)
    expect(reopened.fromMetadata).toBe(true)
    expect(serializeSvgFile(reopened.project)).toBe(saved)
    expect(artwork(readSvgFile(after, name).project)).toBe(after)
  })
})

describe('real-world files, not yet', () => {
  // The model's linear-gradient paint has no field for the source id; it needs a model change.
  it.todo('a gradient the model took over keeps its source id when saved')
  // The kept definitions and stylesheet are stored as inner markup only; the containers' own
  // attributes (an Inkscape `id`, `type="text/css"`) need a field in the preserved document.
  it.todo('the defs and style containers keep their own attributes when saved')
})
