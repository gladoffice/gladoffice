// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Copied layers that reach another drawing (docs/spec/svg-editor.md, Standard commands).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { group, makeProject, rect } from '../bones/testing'
import type { BoneNode } from '../bones/types'
import { importSvg } from '../io/svg-import'
import { exportStaticSvg } from '../io/svg-export'
import { serializeSvgFile } from '../io/svg-file'

/** an editor's own modules: what a tab opened now holds */
async function tab(...nodes: BoneNode[]) {
  vi.resetModules()
  const { Editor } = await import('./editor.svelte')
  const clipboard = await import('./clipboard')
  const editor = new Editor()
  editor.document.replaceProject(makeProject({ bones: [], nodes }), true)
  return { editor, ...clipboard, project: () => editor.document.project }
}

beforeEach(() => sessionStorage.clear())

it('layers cut in a drawing that is closed paste into another, 10 units further each time', async () => {
  const first = await tab(rect('a', { x: 10, y: 10 }))
  first.editor.selection.select(['a'])
  first.cutSelection(first.editor)
  expect(first.project().rootIds).toEqual([])
  // closed: it answers no other tab
  vi.stubGlobal('BroadcastChannel', undefined)
  const other = await tab(rect('own', { x: 0, y: 0 }))
  vi.unstubAllGlobals()
  expect(other.hasClipboardContent()).toBe(true)
  other.pasteClipboard(other.editor)
  other.pasteClipboard(other.editor)
  const { rootIds, nodes } = other.project()
  expect(rootIds).toHaveLength(3)
  expect(rootIds.map((id) => nodes[id]!.transform.x)).toEqual([0, 20, 30])
})

it('a layer copied out of a group pastes on top of a drawing without that group', async () => {
  const first = await tab(rect('a', { x: 10, y: 10 }), group('g', ['a'], {}))
  first.editor.selection.select(['a'])
  first.copySelection(first.editor)
  const other = await tab(rect('own', { x: 0, y: 0 }))
  await vi.waitFor(() => expect(other.hasClipboardContent()).toBe(true))
  other.pasteClipboard(other.editor)
  const { rootIds, nodes } = other.project()
  expect(rootIds).toEqual(['own', other.editor.selection.selectedIds[0]])
  expect(Object.keys(nodes)).toHaveLength(2)
})

it('layers pasted deeper than drawings nest are refused, and nothing is selected', async () => {
  const { MAX_LEVELS } = await import('../model/levels')
  // the chain in `parent` is as deep as drawings nest
  const chain = Array.from({ length: MAX_LEVELS - 3 }, (_, i) =>
    group(`g${i}`, [i ? `g${i - 1}` : 'a'], {}),
  )
  const top = chain.at(-1)!.id
  const open = await tab(rect('a', { x: 0, y: 0 }), ...chain, group('parent', [top], {}))
  open.editor.selection.select([top])
  open.copySelection(open.editor)
  const nodes = [group('parent', [], {}), group('over', ['parent'], {})]
  open.editor.document.replaceProject(makeProject({ bones: [], nodes }), true)
  open.editor.selection.clear()
  const before = open.project()
  open.pasteClipboard(open.editor)
  expect(open.project()).toBe(before)
  expect(open.editor.selection.selectedIds).toEqual([])
})

describe('the definitions kept from a file go with the layers that use them', () => {
  const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 90">'
  const dots = (color: string) =>
    `<pattern id="dots" width="4" height="4"><use href="#dot"/></pattern><circle id="dot" r="1" fill="${color}"/>`
  const drawing = (color: string) =>
    `${SVG}<defs>${dots(color)}<pattern id="unused" width="9" height="9"/></defs><rect id="a" width="50" height="50" fill="url(#dots)"/></svg>`

  async function open(markup: string) {
    const opened = await tab()
    opened.editor.document.replaceProject(importSvg(markup).project, true)
    /** the colour of the dots the last layer is filled with */
    const painted = () => {
      const written = new DOMParser().parseFromString(
        exportStaticSvg(opened.project()),
        'image/svg+xml',
      )
      const at = (reference: string | null | undefined) =>
        written.getElementById(/#([^)]+)/.exec(reference ?? '')?.[1] ?? '')
      const pattern = at(written.documentElement.lastElementChild?.getAttribute('fill'))
      return at(pattern?.firstElementChild?.getAttribute('href'))?.getAttribute('fill')
    }
    return { ...opened, painted, defs: () => opened.project().preserved?.defs ?? '' }
  }

  async function copyFrom(markup: string) {
    const source = await open(markup)
    source.editor.selection.select(source.project().rootIds)
    source.copySelection(source.editor)
    return source
  }

  it('a pattern fill pastes into another drawing with what the pattern uses, once', async () => {
    await copyFrom(drawing('red'))
    const other = await open(`${SVG}</svg>`)
    await vi.waitFor(() => expect(other.hasClipboardContent()).toBe(true))
    other.pasteClipboard(other.editor)
    expect(other.painted()).toBe('red')
    expect(other.defs()).not.toContain('unused')
    const once = other.defs()
    other.pasteClipboard(other.editor)
    expect(other.defs()).toBe(once)
    other.editor.document.undo()
    other.editor.document.undo()
    expect(other.defs()).toBe('')
  })

  it('a name the drawing uses for another definition is changed on the pasted one', async () => {
    await copyFrom(drawing('red'))
    const other = await open(drawing('blue'))
    await vi.waitFor(() => expect(other.hasClipboardContent()).toBe(true))
    expect(other.painted()).toBe('blue')
    other.pasteClipboard(other.editor)
    expect(other.painted()).toBe('red')
    const once = other.defs()
    other.pasteClipboard(other.editor)
    expect(other.defs()).toBe(once)
    // the drawing's own layer keeps its own pattern
    const [own] = other.project().rootIds
    expect(other.project().nodes[own!]!.attrs?.fill).toBe('url(#dots)')
  })

  it('a motion path and an animated paint come along, renamed with what names them', async () => {
    const moving = (d: string, color: string) =>
      `${SVG}<defs><path id="track" d="${d}"/><pattern id="p" width="2" height="2"><circle r="1" fill="${color}"/></pattern></defs>` +
      '<circle r="4" fill="red"><animate attributeName="fill" values="url(#p);red" dur="1s"/>' +
      '<animateMotion dur="2s"><mpath href="#track"/></animateMotion></circle></svg>'
    await copyFrom(moving('M0 0L50 50', 'red'))
    const empty = await open(`${SVG}</svg>`)
    await vi.waitFor(() => expect(empty.hasClipboardContent()).toBe(true))
    empty.pasteClipboard(empty.editor)
    expect(empty.defs()).toContain('id="track"')
    expect(empty.defs()).toContain('id="p"')
    const other = await open(moving('M9 9L1 1', 'blue'))
    await vi.waitFor(() => expect(other.hasClipboardContent()).toBe(true))
    other.pasteClipboard(other.editor)
    const pasted = other.project().nodes[other.editor.selection.selectedIds[0]!]!.preservedChildren
    expect(pasted).toContain('href="#track_2"')
    expect(pasted).toContain('values="url(#p_2);red"')
    expect(other.defs()).toMatch(/id="track_2"[^>]*M0 0L50 50|M0 0L50 50[^>]*id="track_2"/)
  })

  it('a renamed animation is still the one the next waits for', async () => {
    const chain = (r: number) =>
      `${SVG}<defs><symbol id="s"><circle r="${r}"><animate id="one" attributeName="r" to="3" dur="1s"/>` +
      '<animate attributeName="r" to="1" begin="0.5s; one.end+0.2s" dur="1s"/></circle></symbol></defs>' +
      '<use href="#s"/></svg>'
    await copyFrom(chain(1))
    const other = await open(chain(2))
    await vi.waitFor(() => expect(other.hasClipboardContent()).toBe(true))
    other.pasteClipboard(other.editor)
    expect(other.defs()).toContain('id="one_2"')
    expect(other.defs()).toContain('begin="0.5s; one_2.end+0.2s"')
  })

  it('attributes of other programs bring their namespace, so the saved drawing opens again', async () => {
    const labelled = (uri: string) =>
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:ink="${uri}" viewBox="0 0 90 90">` +
      '<g ink:label="L"><rect width="9" height="9" ink:kind="a"/></g></svg>'
    await copyFrom(labelled('urn:one'))
    for (const target of [`${SVG}</svg>`, labelled('urn:one'), labelled('urn:two')]) {
      const other = await open(target)
      await vi.waitFor(() => expect(other.hasClipboardContent()).toBe(true))
      other.pasteClipboard(other.editor)
      const file = serializeSvgFile(other.project())
      const again = new DOMParser().parseFromString(file, 'image/svg+xml')
      expect(again.querySelector('parsererror')).toBeNull()
      const pasted = again.documentElement.lastElementChild!
      expect(pasted.getAttributeNS('urn:one', 'label')).toBe('L')
      expect(pasted.firstElementChild!.getAttributeNS('urn:one', 'kind')).toBe('a')
      other.editor.document.undo()
      expect(exportStaticSvg(other.project())).toBe(exportStaticSvg(importSvg(target).project))
    }
  })

  it("a <use> brings the layer it shows, with that layer's own paint", async () => {
    const shown = (color: string) =>
      `${SVG}<defs><linearGradient id="g"><stop stop-color="${color}"/></linearGradient></defs>` +
      '<g><circle id="dot" r="4" fill="url(#g)"/></g><use id="copy" href="#dot" x="30"/></svg>'
    const source = await open(shown('red'))
    const use = source.project().rootIds[1]!
    source.editor.selection.select([use])
    source.copySelection(source.editor)
    /** the first colour of the circle the last layer shows */
    const seen = (project: ReturnType<typeof source.project>) => {
      const written = new DOMParser().parseFromString(exportStaticSvg(project), 'image/svg+xml')
      const at = (reference?: string | null) =>
        written.getElementById(/#([^)]+)/.exec(reference ?? '')?.[1] ?? '')
      const uses = written.querySelectorAll('use')
      const circle = at(uses[uses.length - 1]!.getAttribute('href'))
      return at(circle?.getAttribute('fill'))?.firstElementChild?.getAttribute('stop-color')
    }
    for (const target of [`${SVG}</svg>`, shown('blue')]) {
      const other = await open(target)
      await vi.waitFor(() => expect(other.hasClipboardContent()).toBe(true))
      other.pasteClipboard(other.editor)
      expect(seen(other.project())).toBe('#ff0000')
      const once = other.defs()
      other.pasteClipboard(other.editor)
      expect(other.defs()).toBe(once)
    }
    // where the layer is, it is the layer that is shown
    source.pasteClipboard(source.editor)
    expect(source.defs()).toBe('')
    expect(seen(source.project())).toBe('#ff0000')
  })

  it('a <use> of a layer and one of its group bring the layer once', async () => {
    const first = await open(
      `${SVG}<g id="both"><circle id="dot" r="4"/></g><use href="#dot"/><use href="#both"/></svg>`,
    )
    first.editor.selection.select(first.project().rootIds.slice(1))
    first.copySelection(first.editor)
    const other = await open(`${SVG}</svg>`)
    await vi.waitFor(() => expect(other.hasClipboardContent()).toBe(true))
    other.pasteClipboard(other.editor)
    expect(other.defs().match(/id="dot"/g)).toHaveLength(1)
    expect(other.defs()).toContain('id="both"')
  })

  it('a paste into the drawing they came from adds none', async () => {
    const source = await copyFrom(drawing('red'))
    const before = source.defs()
    source.pasteClipboard(source.editor)
    expect(source.defs()).toBe(before)
    expect(source.painted()).toBe('red')
  })
})
