// SPDX-License-Identifier: Apache-2.0
// The Swatches tab (docs/spec/svg-asset-library.md, 12).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeProject } from '../../bones/testing'
import { readSvgFile } from '../../io/svg-file'
import { PERSON } from '../../library/testing'
import { Editor, editorContext } from '../../store/editor.svelte'
import SidePanel from '../SidePanel/SidePanel.svelte'
import SwatchesPanel from './SwatchesPanel.svelte'

afterEach(() => document.body.replaceChildren())

describe('Swatches tab', () => {
  it('a document with swatches shows the Swatches tab and one without does not', async () => {
    const editor = new Editor()
    editor.document.replaceProject(readSvgFile(PERSON, 'person.svg').project, true)
    const view = render(SidePanel, { context: editorContext(editor) })
    const names = () => view.getAllByRole('tab').map((tab) => tab.textContent)
    expect(names()).toEqual(['Properties', 'Layers', 'Bones', 'Swatches'])
    view.getByRole('tab', { name: 'Swatches' }).click()
    // the tab's panel loads when first chosen
    await vi.waitFor(() =>
      expect(view.container.querySelectorAll('[data-swatch-row]')).toHaveLength(6),
    )

    // a document without swatches: no tab, and the open tab falls back to Properties
    editor.document.replaceProject(makeProject({ bones: [] }), true)
    flushSync()
    expect(names()).toEqual(['Properties', 'Layers', 'Bones'])
    expect(view.getByRole('tab', { name: 'Properties' }).getAttribute('aria-selected')).toBe('true')
    expect(view.container.querySelector('[data-swatch-row]')).toBeNull()
  })

  it('lists each swatch with its base and tone chips, and a chip edits it in one undo step', async () => {
    const editor = new Editor()
    const opened = readSvgFile(PERSON, 'person.svg').project
    editor.document.replaceProject(opened, true)
    const view = render(SwatchesPanel, { context: editorContext(editor) })
    const skin = view.container.querySelector<HTMLElement>('[data-swatch-row="skin"]')!
    expect(skin.textContent).toContain('skin')
    expect(skin.querySelectorAll('.paint-trigger')).toHaveLength(2)
    expect(skin.querySelector('.swatch-tone .paint-trigger')!.getAttribute('title')).toBe(
      'Edit skin.shade',
    )

    view.getByRole('button', { name: 'Edit skin' }).click()
    flushSync()
    // solid only: no paint type tabs
    expect(view.queryByRole('group', { name: 'skin paint type' })).toBeNull()
    // the controls load on the first opening
    const hex = await vi.waitFor(
      () => {
        const found = view.container.querySelector<HTMLInputElement>('.color-hex-row input')
        if (!found) throw new Error('the colour controls have not loaded yet')
        return found
      },
      { timeout: 15_000 },
    )
    await fireEvent.focus(hex)
    for (const value of ['#7f', '#7fa0e9']) await fireEvent.input(hex, { target: { value } })
    const skinAfter = editor.document.project.swatches!.find((swatch) => swatch.id === 'skin')!
    expect(skinAfter.color).toBe('#7fa0e9')
    const face = Object.values(editor.document.project.nodes).find(
      (node) => node.attrs?.['data-gladoffice-swatch'] === 'skin',
    )!
    expect(face.fill).toEqual({ kind: 'solid', color: '#7fa0e9' })
    editor.document.undo()
    expect(editor.document.project).toBe(opened)
  })
})
