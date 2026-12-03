// SPDX-License-Identifier: Apache-2.0
// View › Onion skin and Motion paths in the editor (docs/spec/svg-bones.md, Onion skin and
// motion paths): the toggles, the shortcut, the overlays' place on the canvas and that the
// document, its undo history and its exports never see them.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { compile } from 'svelte/compiler'
import { afterEach, describe, expect, it } from 'vitest'
import App from '../App.svelte'
import { bone, boneTrack, makeProject, rect } from '../bones/testing'
import { exportStaticSvg } from '../io/svg-export'
import { serializeSvgFile } from '../io/svg-file'
import { createForeign } from '../model/factories'
import type { Project } from '../model/types'
import { Editor } from '../store/editor.svelte'
import { enterMode } from '../store/mode'

afterEach(() => document.body.replaceChildren())

const walkingArm = (): Project =>
  makeProject({
    bones: [bone('arm', null, 100, 100, 0, 50)],
    nodes: [rect('part', { x: 100, y: 90 }, 'arm')],
    tracks: [
      boneTrack('arm', 'rotation', [
        [0, 0],
        [500, 90],
        [1000, 180],
      ]),
    ],
  })

function setup(mode: 'design' | 'animate' = 'animate', project: Project = walkingArm()) {
  const editor = new Editor()
  editor.document.replaceProject(project, true)
  enterMode(editor, mode)
  editor.playback.seek(500)
  const view = render(App, { props: { editor, onImportLottie: () => undefined } })
  const key = (init: KeyboardEventInit) => {
    editor.keyTarget.dispatchEvent(new KeyboardEvent('keydown', { cancelable: true, ...init }))
    flushSync()
  }
  const viewMenu = () => {
    view.getByRole('button', { name: 'View' }).click()
    flushSync()
  }
  /** the lazy overlay module (loaded here first, as the canvas loads it) and its await blocks settle */
  const settled = async () => {
    await import('.')
    for (let round = 0; round < 10; round += 1) await tick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    flushSync()
  }
  return { editor, view, key, viewMenu, settled }
}

describe('onion skin and motion paths', { timeout: 30_000 }, () => {
  it('View › Onion skin and Shift+O toggle the ghosts in Animate mode only', async () => {
    const { editor, view, key, viewMenu, settled } = setup('design')
    viewMenu()
    const designRow = view.getByRole('menuitemcheckbox', { name: /Onion skin/ })
    expect(designRow).toHaveProperty('disabled', true)
    expect(view.getByRole('menuitemcheckbox', { name: /Motion paths/ })).toHaveProperty(
      'disabled',
      true,
    )
    viewMenu()
    key({ key: 'O', shiftKey: true })
    expect(editor.view.onionSkin).toBe(false)

    enterMode(editor, 'animate')
    flushSync()
    viewMenu()
    const row = view.getByRole('menuitemcheckbox', { name: /Onion skin/ })
    expect(row.getAttribute('aria-checked')).toBe('false')
    // the platform's spelling of ⇧O
    expect(row.textContent).toMatch(/Shift\+O|⇧O/)
    row.click()
    flushSync()
    expect(editor.view.onionSkin).toBe(true)
    await settled()
    const svg = view.container.querySelector('svg.artboard')!
    const ghosts = svg.querySelectorAll('.onion-skin .onion-ghost')
    expect([...ghosts].map((ghost) => ghost.getAttribute('data-onion'))).toEqual([
      'before',
      'after',
      'before',
      'after',
    ])
    // under the artwork, and never found as a node
    const skin = svg.querySelector('.onion-skin')!
    const part = svg.querySelector('[data-node-id="part"]')!
    expect(skin.compareDocumentPosition(part) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(skin.querySelector('[data-node-id]')).toBeNull()
    expect(svg.querySelectorAll('[data-node-id="part"]')).toHaveLength(1)
    expect(skin.getAttribute('pointer-events')).toBe('none')
    // the settings show in the timeline with it
    expect(view.getByRole('group', { name: 'Onion skin' })).toBeTruthy()

    // hidden while playing
    editor.playback.play()
    flushSync()
    expect(svg.querySelectorAll('.onion-ghost')).toHaveLength(0)
    editor.playback.pause()
    flushSync()

    key({ key: 'O', shiftKey: true })
    expect(editor.view.onionSkin).toBe(false)
    expect(svg.querySelector('.onion-skin')).toBeNull()
  })

  it('the onion settings change the ghosts', async () => {
    const { editor, view, settled } = setup()
    editor.view.onionSkin = true
    flushSync()
    await settled()
    const group = view.getByRole('group', { name: 'Onion skin' })
    const before = group.querySelector<HTMLInputElement>('input')!
    before.value = '15'
    before.dispatchEvent(new Event('input', { bubbles: true }))
    before.dispatchEvent(new Event('blur'))
    flushSync()
    // 15 is past the limit: 10 before (the playhead is frame 15 of 30, so 7 fit at step 2)
    expect(editor.view.onion.before).toBe(10)
    const svg = view.container.querySelector('svg.artboard')!
    expect(svg.querySelectorAll('.onion-ghost[data-onion="before"]').length).toBeGreaterThan(2)
    expect(before.value).toBe('10')

    // a fraction is stored as a whole number of frames, and the field shows what is stored
    const every = group.querySelectorAll<HTMLInputElement>('input')[2]
    every.value = '2.4'
    every.dispatchEvent(new Event('input', { bubbles: true }))
    every.dispatchEvent(new Event('blur'))
    flushSync()
    expect(editor.view.onion.step).toBe(2)
    expect(every.value).toBe('2')

    // below the least: stored and shown as the least, not restored
    every.value = '0'
    every.dispatchEvent(new Event('input', { bubbles: true }))
    every.dispatchEvent(new Event('blur'))
    flushSync()
    expect(editor.view.onion.step).toBe(1)
    expect(every.value).toBe('1')
  })

  it('onion ghosts follow the playhead once it rests', async () => {
    const { editor, view, settled } = setup()
    editor.view.onionSkin = true
    flushSync()
    await settled()
    const svg = view.container.querySelector('svg.artboard')!
    const ghostMarkup = () =>
      [...svg.querySelectorAll('.onion-ghost')].map((ghost) => ghost.innerHTML).join('|')
    const at500 = ghostMarkup()
    const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))

    // a moving playhead: the ghosts wait
    editor.playback.seek(250)
    flushSync()
    await nextFrame()
    editor.playback.seek(200)
    flushSync()
    await nextFrame()
    flushSync()
    expect(ghostMarkup()).toBe(at500)

    // two frames at rest: they follow
    await nextFrame()
    await nextFrame()
    flushSync()
    expect(ghostMarkup()).not.toBe(at500)
  })

  it('a pause shows the ghosts of the paused frame at once', async () => {
    const { editor, view, settled } = setup()
    editor.view.onionSkin = true
    flushSync()
    await settled()
    const svg = view.container.querySelector('svg.artboard')!
    const times = () =>
      [...svg.querySelectorAll('.onion-ghost')].map((ghost) =>
        Number(ghost.getAttribute('data-time')),
      )
    editor.playback.play()
    flushSync()
    editor.playback.seek(800)
    flushSync()
    editor.playback.pause()
    flushSync()
    const frame = 1000 / 30
    // two frames apart around frame 24 (800 ms), the farthest first
    expect(
      times()
        .map((time) => Math.round(time / frame))
        .sort((a, b) => a - b),
    ).toEqual([20, 22, 26, 28])
    // each ghost is drawn through its side's silhouette filter, flooded in that side's token
    for (const ghost of svg.querySelectorAll('.onion-ghost')) {
      const id = /^url\(#(.+)\)$/.exec(ghost.getAttribute('filter') ?? '')?.[1]
      const filter = svg.querySelector(`filter[id="${id}"]`)
      const side = ghost.getAttribute('data-onion')
      expect(filter?.querySelector(`feFlood.onion-flood-${side}`)).toBeTruthy()
      expect(filter?.querySelector('feComposite')?.getAttribute('in2')).toBe('SourceAlpha')
    }

    // playback ending by itself seeks to the end and pauses in one step: the end's ghosts show
    editor.playback.play()
    flushSync()
    editor.playback.seek(1000)
    editor.playback.pause()
    flushSync()
    // around frame 30, the start's frame in a loop: 26 and 28 before, 2 and 4 after
    expect(
      times()
        .map((time) => Math.round(time / frame))
        .sort((a, b) => a - b),
    ).toEqual([2, 4, 26, 28])
  })

  it('imported markup in a ghost takes no focus, no pointer and no node id', async () => {
    const imported = createForeign({
      id: 'imported',
      markup:
        '<a href="https://example.com/"><rect data-node-id="fake" pointer-events="all" style="pointer-events: auto" width="10" height="10"/></a>',
      bbox: { x: 0, y: 0, width: 10, height: 10 },
    })
    const project = walkingArm()
    const { editor, view, settled } = setup('animate', {
      ...project,
      nodes: { ...project.nodes, imported },
      rootIds: [...project.rootIds, 'imported'],
    })
    editor.view.onionSkin = true
    flushSync()
    await settled()
    const skin = view.container.querySelector('svg.artboard .onion-skin')!
    expect(skin.querySelectorAll('.onion-ghost a')).toHaveLength(4)
    for (const link of skin.querySelectorAll('a')) expect(link.getAttribute('tabindex')).toBe('-1')
    expect(skin.querySelector('[data-node-id]')).toBeNull()
    // nothing inside a ghost is hit, whatever its own attributes or an imported stylesheet say:
    // the ghost is inert and its every element takes no pointer events (an important rule)
    for (const ghost of skin.querySelectorAll('.onion-ghost'))
      expect(ghost.hasAttribute('inert')).toBe(true)
    const source = readFileSync(join(import.meta.dirname, 'OnionGhost.svelte'), 'utf8')
    const { css } = compile(source, { filename: 'OnionGhost.svelte', css: 'external' })
    expect(css?.code).toMatch(/\.onion-ghost\.svelte-\w+ \*\s*\{\s*pointer-events: none !important/)
  })

  it('motion paths draw the selected bone tip over the artwork', async () => {
    const { editor, view, viewMenu, settled } = setup()
    editor.selection.selectBone('arm')
    viewMenu()
    view.getByRole('menuitemcheckbox', { name: /Motion paths/ }).click()
    flushSync()
    await settled()
    const path = view.container.querySelector('[data-motion-path="bone:arm"]')!
    expect(path).toBeTruthy()
    expect(path.querySelectorAll('.motion-path-key')).toHaveLength(3)
    expect(path.closest('.motion-paths')!.getAttribute('pointer-events')).toBe('none')
  })

  it('the onion skin and motion paths change neither the document nor the undo history', async () => {
    const { editor, view, settled } = setup()
    const project = editor.document.project
    const saved = serializeSvgFile(project)
    const exported = exportStaticSvg(project, 500)
    editor.selection.select(['part'])
    editor.view.onionSkin = true
    editor.view.motionPaths = true
    editor.view.onion = { before: 3, after: 3, step: 1 }
    flushSync()
    await settled()
    expect(view.container.querySelectorAll('.onion-ghost').length).toBe(6)
    expect(view.container.querySelector('[data-motion-path="node:part"]')).toBeTruthy()
    expect(editor.document.project).toBe(project)
    expect(editor.document.canUndo()).toBe(false)
    expect(editor.document.isDirty()).toBe(false)
    expect(serializeSvgFile(editor.document.project)).toBe(saved)
    expect(exportStaticSvg(editor.document.project, 500)).toBe(exported)
  })
})
