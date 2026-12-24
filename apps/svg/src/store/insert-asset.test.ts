// SPDX-License-Identifier: Apache-2.0
// Assets in insert mode (docs/spec/svg-editor.md, SVG assets): the picked asset's shapes
// join the drawing as one group, centred, selected, one undo step.
import { describe, expect, it, vi } from 'vitest'
import type { LibraryInsertItem } from '@gladoffice/platform'
import { deliverLibraryItem } from '@gladoffice/platform/library-insert'
import { exportStaticSvg } from '../io/svg-export'
import { readSvgFile, serializeSvgFile } from '../io/svg-file'
import { makeProject, rect } from '../bones/testing'
import { MAX_LEVELS, NestedTooDeepError } from '../model/levels'
import type { GroupNode } from '../model/types'
import { Editor, type EditorHost } from './editor.svelte'
import { insertAsset, insertLibraryItem } from './insert-asset'
import { enterMode } from './mode'

/** the editor's handle as the mount makes it, for the shell's one write gate */
const handleOf = (editor: Editor) => ({
  insertLibraryItem: (item: LibraryInsertItem) => insertLibraryItem(editor, item),
})

/** a library-style asset with a gradient `g-1` in the given colours */
const shaded = (from: string, to: string) =>
  new TextEncoder().encode(
    '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><defs>' +
      '<linearGradient id="g-1" x1="0" y1="0" x2="0" y2="100" gradientUnits="userSpaceOnUse">' +
      `<stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/>` +
      '</linearGradient></defs><rect x="0" y="0" width="100" height="100" fill="url(#g-1)"/></svg>',
  )

const STAR = new TextEncoder().encode(
  '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50" viewBox="0 0 100 50">' +
    '<rect id="a" x="0" y="0" width="40" height="50" fill="#ff0000"/>' +
    '<circle cx="75" cy="25" r="25" fill="#00ff00"/></svg>',
)
const star: LibraryInsertItem = {
  library: 'svg-assets',
  file: { id: 'star', name: 'Star.svg', bytes: STAR, mimeType: 'image/svg+xml', lastModified: 1 },
}

function editorWith(host: Partial<EditorHost> = {}) {
  const editor = new Editor({
    host: {
      request: () => undefined,
      exportFile: async () => false,
      pickFile: async () => null,
      ...host,
    },
  })
  // a drawing that already has a layer whose id the asset also uses
  editor.document.replaceProject(makeProject({ bones: [], nodes: [rect('a', {})] }), true)
  enterMode(editor, 'design')
  return editor
}

describe('insert an SVG asset', () => {
  it("a drawing with an Inkscape file's layers inserted opens again", () => {
    const editor = editorWith()
    insertAsset(editor, {
      name: 'Ink.svg',
      bytes: new TextEncoder().encode(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"' +
          ' xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"' +
          ' xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.0.dtd">' +
          '<g inkscape:label="Layer 1"><path d="M0 0L9 9Z" sodipodi:nodetypes="ccc"/></g></svg>',
      ),
    })
    const file = serializeSvgFile(editor.document.project)
    expect(readSvgFile(file, 'a.svg').fromMetadata).toBe(true)
    expect(file).toContain('inkscape:label="Layer 1"')
  })

  it('an asset brings the kept definitions its shapes use', () => {
    const editor = editorWith()
    insertAsset(editor, {
      name: 'Dots.svg',
      bytes: new TextEncoder().encode(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><defs>' +
          '<pattern id="dots" width="4" height="4"><circle r="1"/></pattern></defs>' +
          '<rect width="9" height="9" fill="url(#dots)"/></svg>',
      ),
    })
    expect(exportStaticSvg(editor.document.project)).toMatch(
      /<pattern id="dots".*<rect[^>]*fill="url\(#dots\)"/s,
    )
  })

  it('two inserted assets whose kept markup has the same ids keep their own', () => {
    const editor = editorWith()
    const asset = (color: string) =>
      new TextEncoder().encode(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9">' +
          `<switch><g><linearGradient id="g"><stop stop-color="${color}"/></linearGradient>` +
          '<rect width="9" height="9" fill="url(#g)"/></g></switch>' +
          '<circle id="c" r="2"><animate id="one" attributeName="r" to="3" dur="1s"/>' +
          '<animate attributeName="r" to="1" begin="one.end" dur="1s"/></circle><use href="#c"/></svg>',
      )
    insertAsset(editor, { name: 'Red.svg', bytes: asset('red') })
    insertAsset(editor, { name: 'Blue.svg', bytes: asset('blue') })
    const written = new DOMParser().parseFromString(
      exportStaticSvg(editor.document.project),
      'image/svg+xml',
    )
    const ids = Array.from(written.querySelectorAll('[id]'), (element) => element.id)
    expect(new Set(ids).size).toBe(ids.length)
    const colours = Array.from(written.querySelectorAll('switch rect'), (element) => {
      const id = /#([^)]+)/.exec(element.getAttribute('fill')!)![1]!
      return written.getElementById(id)!.firstElementChild!.getAttribute('stop-color')
    })
    expect(colours).toEqual(['red', 'blue'])
    const circles = Array.from(written.querySelectorAll('circle'))
    for (const circle of circles)
      expect(circle.lastElementChild!.getAttribute('begin')).toBe(
        `${circle.firstElementChild!.id}.end`,
      )
    expect(Array.from(written.querySelectorAll('use'), (use) => use.getAttribute('href'))).toEqual(
      circles.map((circle) => `#${circle.id}`),
    )
  })

  it('an asset is inserted as one centred, selected group of editable shapes', () => {
    const editor = editorWith()
    const before = editor.document.project
    insertAsset(editor, { name: 'Star.svg', bytes: STAR })
    const project = editor.document.project
    expect(project.rootIds).toHaveLength(before.rootIds.length + 1)
    const group = project.nodes[project.rootIds.at(-1)!] as GroupNode
    expect(group.type).toBe('group')
    expect(group.name).toBe('Star')
    expect(editor.selection.selectedIds).toEqual([group.id])
    // the shapes, under new ids (the drawing's own layer "a" is untouched)
    expect(group.children).toHaveLength(2)
    expect(group.children).not.toContain('a')
    expect(group.children.map((id) => project.nodes[id]!.type)).toEqual(['rect', 'ellipse'])
    expect(project.nodes.a).toBe(before.nodes.a)
    // centred on the artboard
    expect(group.transform.x + 50).toBeCloseTo(project.width / 2)
    expect(group.transform.y + 25).toBeCloseTo(project.height / 2)
    // one undo step takes it out again
    editor.document.undo()
    expect(editor.document.project.rootIds).toEqual(before.rootIds)
  })

  it('an asset its own group would nest too deep is refused before anything changes', () => {
    const editor = editorWith()
    const before = editor.document.project
    const deep = (groups: number) => ({
      name: 'deep.svg',
      bytes: new TextEncoder().encode(
        `<svg xmlns="http://www.w3.org/2000/svg">${'<g>'.repeat(groups)}<rect width="4" height="4"/>${'</g>'.repeat(groups)}</svg>`,
      ),
    })
    expect(() => insertAsset(editor, deep(MAX_LEVELS - 2))).toThrow(NestedTooDeepError)
    expect(editor.document.project).toBe(before)
    insertAsset(editor, deep(MAX_LEVELS - 3))
    expect(editor.document.canUndo()).toBe(true)
  })

  it('two inserted assets with the same gradient id keep their own colours', () => {
    // ids are file-local (svg-asset-library.md, 1): the library reuses g-1, neck… across assets
    const editor = editorWith()
    insertAsset(editor, { name: 'Red.svg', bytes: shaded('#ff0000', '#880000') })
    insertAsset(editor, { name: 'Blue.svg', bytes: shaded('#0000ff', '#000088') })
    const svg = exportStaticSvg(editor.document.project)
    const gradients = [...svg.matchAll(/<linearGradient id="([^"]+)"[\s\S]*?<\/linearGradient>/g)]
    const ids = gradients.map((m) => m[1])
    expect(ids).toHaveLength(2)
    expect(new Set(ids).size).toBe(2)
    expect(svg).not.toContain('"g-1"')
    expect(gradients.map((m) => m[0].includes('#ff0000') && m[0].includes('#880000'))).toEqual([
      true,
      false,
    ])
    expect(gradients.map((m) => m[0].includes('#0000ff') && m[0].includes('#000088'))).toEqual([
      false,
      true,
    ])
  })

  it('a library asset sent to the SVG editor joins the drawing as one group', async () => {
    // the shell library's Insert into this drawing (docs/spec/libraries.md, 3 and 5)
    const editor = editorWith()
    const roots = editor.document.project.rootIds.length
    expect(await deliverLibraryItem(handleOf(editor), star, () => true)).toBe(true)
    const project = editor.document.project
    expect(project.rootIds).toHaveLength(roots + 1)
    const group = project.nodes[project.rootIds.at(-1)!] as GroupNode
    expect(group.name).toBe('Star')
    expect(editor.selection.selectedIds).toEqual([group.id])
    // one undo step; another library's item is not this editor's
    editor.document.undo()
    expect(editor.document.project.rootIds).toHaveLength(roots)
    const sound = { library: 'sounds', sound: 'pop', name: 'Pop' } as const
    expect(await deliverLibraryItem(handleOf(editor), sound, () => true)).toBe(false)
    expect(editor.document.canUndo()).toBe(false)
  })

  it('a file taken by another window while the item was prepared gets nothing', async () => {
    const editor = editorWith()
    const before = editor.document.project
    let writable = true
    const taken = deliverLibraryItem(handleOf(editor), star, () => writable)
    writable = false
    expect(await taken).toBe(false)
    expect(editor.document.project).toBe(before)
    // an asset the drawing cannot read is refused (the shell opens it apart), never a toast
    const broken = { ...star, file: { ...star.file, bytes: new TextEncoder().encode('<svg') } }
    expect(await deliverLibraryItem(handleOf(editor), broken, () => true)).toBe(false)
    expect(editor.document.canUndo()).toBe(false)
  })

  it('the Assets button opens the shell library to insert here', () => {
    const openAssets = vi.fn()
    expect(editorWith({ openAssets }).host.openAssets).toBe(openAssets)
  })
})
