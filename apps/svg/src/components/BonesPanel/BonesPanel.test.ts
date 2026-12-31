// SPDX-License-Identifier: Apache-2.0
// The Bones tab (docs/spec/svg-bones.md, Editing: Bones panel).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bone, makeProject, rect } from '../../bones/testing'
import { readSvgFile } from '../../io/svg-file'
import { COIN, PERSON } from '../../library/testing'
import type { Project } from '../../model/types'
import { Editor, editorContext } from '../../store/editor.svelte'
import { enterMode } from '../../store/mode'
import BonesPanel from './BonesPanel.svelte'

afterEach(() => document.body.replaceChildren())

/** hip → thigh → shin, and a foot target with a leg IK on thigh and shin. */
function leg(): Project {
  return makeProject({
    bones: [
      bone('hip', null, 100, 100, 0, 20),
      bone('thigh', 'hip', 20, 0, 90, 80),
      bone('shin', 'thigh', 80, 0, 0, 80),
      bone('foot', null, 120, 260),
    ],
    ik: [{ id: 'leg', name: 'shin IK', boneIds: ['thigh', 'shin'], targetId: 'foot', bend: 1 }],
  })
}

/** Fires a drag event and returns whether the panel let it go uncancelled. */
function dragEvent(target: Element, type: 'dragstart' | 'dragover' | 'drop'): boolean {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'dataTransfer', {
    value: { setData: () => undefined, dropEffect: 'none', effectAllowed: 'all' },
  })
  const uncancelled = target.dispatchEvent(event)
  flushSync()
  return uncancelled
}

function setup(project: Project) {
  const editor = new Editor()
  editor.document.replaceProject(project, true)
  enterMode(editor, 'design')
  const view = render(BonesPanel, { context: editorContext(editor) })
  const row = (id: string) => view.container.querySelector<HTMLElement>(`[data-bone-row="${id}"]`)!
  return { editor, view, row }
}

describe('Bones panel', () => {
  it('says how to draw a bone when there is none', () => {
    const { view } = setup(makeProject({ bones: [] }))
    expect(view.container.textContent).toContain('choose the Bone tool (B)')
    expect(view.queryByRole('tree')).toBeNull()
  })

  it("the Bones panel rigs a drawing by its layers' names", async () => {
    const named = PERSON.replace(/<metadata>[\s\S]*?<\/metadata>/, '').replaceAll(
      'data-gladoffice-bone=',
      'id=',
    )
    const headless = setup(readSvgFile(named.replace('id="head"', 'id="skull"'), 'a.svg').project)
    const toast = vi.spyOn(headless.editor, 'showToast')
    await fireEvent.click(headless.view.getByRole('button', { name: 'Rig by layer names' }))
    expect(toast.mock.calls[0]![0]).toMatchObject({ vars: { names: 'head' } })
    headless.view.unmount()

    const { editor, view } = setup(readSvgFile(named, 'a.svg').project)
    await fireEvent.click(view.getByRole('button', { name: 'Rig by layer names' }))
    expect(view.getByRole('button', { name: 'Motion' })).toBeTruthy()
    expect(editor.document.project.ik).toHaveLength(4)
    editor.document.undo()
    flushSync()
    expect(editor.document.project.bones ?? {}).toEqual({})
  })

  it('the empty Bones tab in Animate says the Bone tool is Design mode only', () => {
    const { editor, view } = setup(makeProject({ bones: [] }))
    expect(view.container.textContent).not.toContain('Design mode only')
    enterMode(editor, 'animate')
    flushSync()
    expect(view.container.textContent).toContain('Bone (B): Design mode only')
  })

  it("the Bones panel lists each bone's parts and a click selects the part", () => {
    const project = leg()
    const { editor, view, row } = setup(
      makeProject({
        bones: Object.values(project.bones!),
        ik: project.ik,
        nodes: [rect('calf', { x: 0, y: 0 }, 'shin'), rect('boot', { x: 0, y: 40 }, 'shin')],
      }),
    )
    const parts = view.container.querySelectorAll<HTMLElement>('[data-part-row]')
    // under its bone, one level deeper, top layer first
    expect([...parts].map((part) => part.dataset.partRow)).toEqual(['boot', 'calf'])
    expect(parts[0].getAttribute('aria-level')).toBe('4')
    expect(row('shin').nextElementSibling).toBe(parts[0])
    expect(parts[1].nextElementSibling).toBe(row('foot'))
    parts[1].click()
    flushSync()
    expect(editor.selection.selectedIds).toEqual(['calf'])
    expect(editor.selection.selectedBoneId).toBeNull()
  })

  it('lists the tree indented by depth, marks IK targets and selects on click', () => {
    const { editor, view, row } = setup(leg())
    const items = view.getAllByRole('treeitem')
    expect(items.map((item) => item.getAttribute('aria-label'))).toEqual([
      'hip',
      'thigh',
      'shin',
      'foot',
    ])
    expect(items.map((item) => item.getAttribute('aria-level'))).toEqual(['1', '2', '3', '1'])
    expect(row('foot').textContent).toContain('IK target')
    expect(row('shin').textContent).not.toContain('IK target')
    expect(view.getByRole('button', { name: 'Delete bone' })).toHaveProperty('disabled', true)
    row('thigh').click()
    flushSync()
    expect(editor.selection.selectedBoneId).toBe('thigh')
    expect(row('thigh').getAttribute('aria-selected')).toBe('true')
    expect(row('thigh').tabIndex).toBe(0)
  })

  it('renames by double-click and by F2, moves with the arrow keys and deletes with Delete', async () => {
    const { editor, view, row } = setup(leg())
    fireEvent.dblClick(row('hip'))
    flushSync()
    const input = view.getByRole('textbox', { name: 'Bone name' }) as HTMLInputElement
    input.value = 'pelvis'
    fireEvent.input(input)
    fireEvent.keyDown(input, { key: 'Enter' })
    flushSync()
    expect(editor.document.project.bones!.hip.name).toBe('pelvis')

    row('hip').click()
    flushSync()
    fireEvent.keyDown(row('hip'), { key: 'ArrowDown' })
    await tick()
    expect(editor.selection.selectedBoneId).toBe('thigh')
    await vi.waitFor(() => expect(document.activeElement).toBe(row('thigh')))
    fireEvent.keyDown(row('thigh'), { key: 'F2' })
    flushSync()
    expect(view.getByRole('textbox', { name: 'Bone name' })).toHaveProperty('value', 'thigh')
    fireEvent.keyDown(view.getByRole('textbox', { name: 'Bone name' }), { key: 'Escape' })
    flushSync()

    fireEvent.keyDown(row('thigh'), { key: 'Delete' })
    await tick()
    const project = editor.document.project
    expect(project.bones!.thigh).toBeUndefined()
    // its child moves to its parent, and the IK that used it is gone (bones/edit.ts)
    expect(project.bones!.shin.parentId).toBe('hip')
    expect(project.ik).toEqual([])
    editor.document.undo()
    expect(editor.document.project.bones!.thigh).toBeDefined()
  })

  it('reparents by drag, refuses its own descendant and makes a root on empty space', () => {
    const { editor, view, row } = setup(leg())
    dragEvent(row('hip'), 'dragstart')
    // a drag-over left uncancelled shows the not-allowed cursor
    expect(dragEvent(row('shin'), 'dragover')).toBe(true)
    dragEvent(row('shin'), 'drop')
    expect(editor.document.project.bones!.hip.parentId).toBeNull()

    dragEvent(row('foot'), 'dragstart')
    expect(dragEvent(row('shin'), 'dragover')).toBe(false)
    expect(row('shin').classList).toContain('is-drop-inside')
    dragEvent(row('shin'), 'drop')
    expect(editor.document.project.bones!.foot.parentId).toBe('shin')

    dragEvent(row('foot'), 'dragstart')
    const tree = view.getByRole('tree')
    expect(dragEvent(tree, 'dragover')).toBe(false)
    dragEvent(tree, 'drop')
    expect(editor.document.project.bones!.foot.parentId).toBeNull()
  })

  it('lists IK constraints with a bend toggle and a remove button', () => {
    const { editor, view } = setup(leg())
    const flip = view.getByRole('button', { name: 'Flip bend of shin IK' })
    expect(flip.getAttribute('aria-pressed')).toBe('false')
    flip.click()
    flushSync()
    expect(editor.document.project.ik![0].bend).toBe(-1)
    expect(flip.getAttribute('aria-pressed')).toBe('true')
    view.getByRole('button', { name: 'Remove shin IK' }).click()
    flushSync()
    expect(editor.document.project.ik).toEqual([])
    // the target bone stays
    expect(editor.document.project.bones!.foot).toBeDefined()
    expect(view.queryByRole('button', { name: 'Flip bend of shin IK' })).toBeNull()
  })

  it('the Motion menu applies a motion at the playhead in one undo step', () => {
    const { editor, view } = setup(readSvgFile(PERSON, 'person.svg').project)
    expect(view.queryByRole('button', { name: 'Motion' })).not.toBeNull()
    editor.playback.seek(250)
    view.getByRole('button', { name: 'Motion' }).click()
    flushSync()
    const items = view.getAllByRole('menuitem').map((item) => item.textContent)
    expect(items).toEqual(['Idle', 'Walk', 'Run', 'Wave', 'Sit', 'Jump', 'Talk'])
    view.getByRole('menuitem', { name: 'Walk' }).click()
    flushSync()
    expect(view.queryByRole('menu')).toBeNull()
    expect(editor.mode.mode).toBe('animate')
    const times = editor.document.project.tracks.flatMap((track) =>
      track.keyframes.map((k) => k.time),
    )
    expect(Math.min(...times)).toBe(250)
    editor.document.undo()
    expect(editor.document.project.tracks).toEqual([])
  })

  it('a frames asset opens in the SVG Vector editor with its clips in the Motion menu', () => {
    const { editor, view } = setup(readSvgFile(COIN, 'coin.svg').project)
    // one group per frame, named after it, the first shown and the others hidden
    const { project } = editor.document
    expect(
      project.rootIds.map((id) => [project.nodes[id].name, project.nodes[id].opacity]),
    ).toEqual([
      ['spin-1', 1],
      ['spin-2', 0],
      ['spin-3', 0],
      ['spin-4', 0],
    ])
    editor.playback.seek(250)
    view.getByRole('button', { name: 'Motion' }).click()
    flushSync()
    expect(view.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['spin'])
    view.getByRole('menuitem', { name: 'spin' }).click()
    flushSync()
    expect(editor.mode.mode).toBe('animate')
    const tracks = editor.document.project.tracks
    expect(tracks.map((track) => track.property)).toEqual(Array(4).fill('opacity'))
    expect(Math.min(...tracks.flatMap((track) => track.keyframes.map((k) => k.time)))).toBe(250)
    editor.document.undo()
    expect(editor.document.project.tracks).toEqual([])
  })

  it('offers no Motion menu without a standard rig', () => {
    const { view } = setup(leg())
    expect(view.queryByRole('button', { name: 'Motion' })).toBeNull()
  })
})
