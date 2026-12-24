// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Copied layers that reach another drawing (docs/spec/svg-editor.md, Standard commands).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { group, makeProject, rect } from '../bones/testing'
import type { BoneNode } from '../bones/types'
import { importSvg } from '../io/svg-import'
import { exportStaticSvg } from '../io/svg-export'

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

  it('a paste into the drawing they came from adds none', async () => {
    const source = await copyFrom(drawing('red'))
    const before = source.defs()
    source.pasteClipboard(source.editor)
    expect(source.defs()).toBe(before)
    expect(source.painted()).toBe('red')
  })
})
