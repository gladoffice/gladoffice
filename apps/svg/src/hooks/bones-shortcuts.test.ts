// SPDX-License-Identifier: Apache-2.0
// The Bone tool in the toolbar and the keyboard, Delete for a bone, the Bones tab and
// View › Show bones (docs/spec/svg-bones.md, Editing).
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import App from '../App.svelte'
import { bone, makeProject } from '../bones/testing'
import type { Project } from '../model/types'
import { Editor } from '../store/editor.svelte'
import { enterMode } from '../store/mode'

afterEach(() => document.body.replaceChildren())

function setup(project: Project, mode: 'design' | 'animate' = 'design') {
  const editor = new Editor()
  editor.document.replaceProject(project, true)
  enterMode(editor, mode)
  const view = render(App, { props: { editor, onImportLottie: () => undefined } })
  const key = (init: KeyboardEventInit) => {
    editor.keyTarget.dispatchEvent(new KeyboardEvent('keydown', { cancelable: true, ...init }))
    flushSync()
  }
  return { editor, view, key }
}

const twoBones = () =>
  makeProject({ bones: [bone('arm', null, 10, 10, 0, 40), bone('hand', 'arm', 40, 0, 0, 20)] })

// the whole editor mounts in each test: generous on a loaded machine
describe('Bone tool and bone shortcuts', { timeout: 30_000 }, () => {
  it('B picks the Bone tool in Design mode, Escape ends it, Animate mode disables it', () => {
    const { editor, view, key } = setup(makeProject({ bones: [] }))
    const button = view.getByRole('button', { name: 'Bone' })
    expect(button.getAttribute('title')).toBe('Bone (B)')
    key({ key: 'b' })
    expect(editor.tool.active).toBe('bone')
    expect(button.classList).toContain('is-active')
    key({ key: 'Escape' })
    expect(editor.tool.active).toBe('select')

    key({ key: 'b' })
    enterMode(editor, 'animate')
    flushSync()
    expect(editor.tool.active).toBe('select')
    expect(button).toHaveProperty('disabled', true)
    key({ key: 'b' })
    expect(editor.tool.active).toBe('select')
  })

  it('Delete removes the selected bone', () => {
    const { editor, key } = setup(twoBones())
    editor.selection.selectBone('hand')
    key({ key: 'Delete' })
    expect(editor.document.project.bones!.hand).toBeUndefined()
    expect(editor.selection.selectedBoneId).toBeNull()
  })

  it('has a Bones tab beside Layers', async () => {
    const { view } = setup(twoBones())
    const tabs = view.getAllByRole('tab')
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Properties', 'Layers', 'Bones'])
    tabs[2].click()
    flushSync()
    // the Bones tab loads when it is first shown (svg-editor.md, Inspector tabs)
    expect(await view.findByRole('tree', { name: 'Bone tree' })).toBeTruthy()
  })

  it('View › Show bones is checked by default and hides the overlay', () => {
    const { editor, view } = setup(twoBones())
    view.getByRole('button', { name: 'View' }).click()
    flushSync()
    const item = view.getByRole('menuitemcheckbox', { name: /Show bones/ })
    expect(item.getAttribute('aria-checked')).toBe('true')
    item.click()
    flushSync()
    expect(editor.view.showBones).toBe(false)
    expect(view.container.querySelector('.bone-overlay')).toBeNull()
  })

  it('disables Show bones in a document without bones', () => {
    const { view } = setup(makeProject({ bones: [] }))
    view.getByRole('button', { name: 'View' }).click()
    flushSync()
    expect(view.getByRole('menuitemcheckbox', { name: /Show bones/ })).toHaveProperty(
      'disabled',
      true,
    )
  })
})
