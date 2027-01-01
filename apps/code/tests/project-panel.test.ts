// SPDX-License-Identifier: Apache-2.0
// The Project panel against files another program changes (docs/spec/editors/code-text.md,
// Project folder).
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { undo } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import type { Platform } from '@gladoffice/platform'
import ProjectPanel from '../src/project/ProjectPanel.svelte'
import type { ProjectHost } from '../src/project/agent'
import { en, type CodeStrings } from '../src/strings'

const bytes = (text: string) => new TextEncoder().encode(text)

/** a picked folder with one level of files */
function folder(files: Map<string, Uint8Array>) {
  return {
    kind: 'directory' as const,
    name: 'project',
    async *values() {
      for (const name of files.keys()) yield { kind: 'file' as const, name }
    },
    readUpTo: async (name: string) => {
      const found = files.get(name)
      if (!found) throw new DOMException('gone', 'NotFoundError')
      return found
    },
    removeKind: async (name: string) => void files.delete(name),
    getFileHandle: async (name: string) => ({
      createWritable: async () => ({
        write: async (data: Uint8Array) => void files.set(name, data.slice()),
        close: async () => {},
      }),
    }),
  }
}

let cleanup: (() => void) | undefined
afterEach(() => cleanup?.())

async function open(name: string, content: string, show = true) {
  const files = new Map([[name, bytes(content)]])
  const confirm = vi.fn(async () => false)
  let host!: ProjectHost
  const platform = {
    files: { canSaveFolders: () => true, pickProjectFolder: async () => folder(files) },
    dialogs: { confirm },
  } as unknown as Platform
  const target = document.body.appendChild(document.createElement('div'))
  const panel = mount(ProjectPanel, {
    target,
    props: { platform, strings: en as CodeStrings, onHost: (given: ProjectHost) => (host = given) },
  })
  cleanup = () => {
    void unmount(panel)
    target.remove()
  }
  const element = <T extends HTMLElement>(selector: string) =>
    vi.waitFor(() => {
      const found = target.querySelector<T>(selector)
      expect(found).toBeTruthy()
      return found!
    })
  const view = async (path = name) =>
    EditorView.findFromDOM(await element(`[data-project-text="${path}"] .cm-editor`))!
  const openFile = async () => (await element(`[data-project-path="${name}"]`)).click()
  ;(await element('.code-project-open')).click()
  if (show) await openFile()
  return {
    confirm,
    element,
    project: () => host.project()!,
    view,
    openFile,
    text: () => new TextDecoder('utf-8', { ignoreBOM: true }).decode(files.get(name)),
    change: (text: string) => files.set(name, bytes(text)),
    edited: () => !!target.querySelector('.code-project-dot'),
    save: async () => {
      flushSync()
      ;(await element('[data-project-action="save"]')).click()
    },
  }
}

it('a save asks before it replaces a project file changed on disk', async () => {
  const project = await open('a.md', 'one')
  ;(await project.view()).dispatch({ changes: { from: 3, insert: ' mine' } })
  project.change('theirs')
  await project.save()
  await vi.waitFor(() => expect(project.confirm).toHaveBeenCalledTimes(1))
  expect(project.confirm).toHaveBeenCalledWith(
    '“a.md” was changed on disk by another program since it was opened here.',
    { confirm: 'Replace' },
  )
  expect(project.text()).toBe('theirs')
  expect(project.edited()).toBe(true)

  project.confirm.mockResolvedValue(true)
  await project.save()
  await vi.waitFor(() => expect(project.text()).toBe('one mine'))
  await vi.waitFor(() => expect(project.edited()).toBe(false))

  // its own write raises no question
  ;(await project.view()).dispatch({ changes: { from: 0, insert: 'x' } })
  await project.save()
  await vi.waitFor(() => expect(project.text()).toBe('xone mine'))
  expect(project.confirm).toHaveBeenCalledTimes(2)
})

it('the project panel is worked with the keys, and the focus stays in it', async () => {
  const project = await open('a.md', 'one')
  await project.view()
  const press = (target: Element, key: string, repeat = false) => {
    const init = { key, repeat, bubbles: true, cancelable: true }
    target.dispatchEvent(new KeyboardEvent('keydown', init))
    flushSync()
  }
  const tab = await project.element('[role="tab"]')
  // a tab list holds tabs only: Delete closes one (docs/spec/accessibility.md, Names, roles and states)
  const close = await project.element('.code-project-close')
  expect([close.ariaHidden, close.tabIndex]).toEqual(['true', -1])
  const pane = await project.element('[role="tabpanel"]')
  expect(pane.getAttribute('aria-labelledby')).toBe(tab.id)
  const row = await project.element('[role="treeitem"]')
  row.focus()
  press(row, 'F2')
  const field = await project.element('.code-project-name input')
  press(field, 'Escape')
  await vi.waitFor(() => expect(document.activeElement).toBe(row))
  // who went on elsewhere while the folder was slow is left there
  const refresh = await project.element('[data-project-action="refresh"]')
  ;(await project.element('[data-project-action="new"]')).click()
  const name = await project.element<HTMLInputElement>('.code-project-name input')
  name.value = 'b.md'
  name.dispatchEvent(new Event('input', { bubbles: true }))
  name.form!.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }))
  refresh.focus()
  const second = await project.element('[data-project-tab="b.md"]')
  await new Promise((done) => setTimeout(done))
  expect(document.activeElement).toBe(refresh)
  second.focus()
  press(second, 'Delete')
  await vi.waitFor(() => expect(document.activeElement).toBe(tab))
  // the key is still held: neither the next tab nor a file goes
  press(tab, 'Delete', true)
  press(row, 'Delete', true)
  await new Promise((done) => setTimeout(done))
  expect(tab.isConnected).toBe(true)
  expect(project.confirm).not.toHaveBeenCalled()
  press(tab, 'Delete')
  await vi.waitFor(() => expect(document.querySelector('[role="tab"]')).toBeNull())
  await vi.waitFor(() => expect(document.activeElement?.getAttribute('role')).toBe('treeitem'))
  row.focus()
  press(row, 'Enter')
  await project.view()
  // the row that is left takes the focus of the one that is deleted
  project.change('one')
  project.confirm.mockResolvedValue(true)
  row.focus()
  press(row, 'Delete')
  await vi.waitFor(() => expect(row.isConnected).toBe(false))
  await vi.waitFor(() => expect(document.activeElement).not.toBe(document.body))
})

it('Enter opens the first project file when Tab went to it', async () => {
  const project = await open('a.md', 'one', false)
  const row = await project.element('[role="treeitem"]')
  row.focus()
  row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await project.view()
})

it('an edited project file keeps its byte-order mark and CRLF', async () => {
  const project = await open('a.txt', '\uFEFFone\r\ntwo\r\n')
  const view = await project.view()
  expect(view.state.doc.lines).toBe(3)
  expect(view.state.doc.line(1).text).toBe('one')
  view.dispatch({ changes: { from: 3, insert: '!\nnew' } })
  await project.save()
  await vi.waitFor(() => expect(project.text()).toBe('\uFEFFone!\r\nnew\r\ntwo\r\n'))
  expect(project.confirm).not.toHaveBeenCalled()
})

it('a project file opened again shows what is on disk now', async () => {
  const project = await open('a.md', 'one')
  await project.view()
  project.change('two')
  await project.openFile()
  await vi.waitFor(async () => expect((await project.view()).state.doc.toString()).toBe('two'))
  ;(await project.view()).dispatch({ changes: { from: 3, insert: ' mine' } })
  project.change('three')
  await project.openFile()
  await new Promise((resolve) => setTimeout(resolve))
  expect((await project.view()).state.doc.toString()).toBe('two mine')
  expect(project.edited()).toBe(true)
})

it('a rename keeps the undo history of the open file', async () => {
  const project = await open('a.md', 'one')
  const view = await project.view()
  view.dispatch({ changes: { from: 3, insert: ' mine' } })
  ;(await project.element('[data-project-action="rename"]')).click()
  const field = await project.element<HTMLInputElement>('.code-project-name input')
  field.value = 'c.md'
  field.dispatchEvent(new Event('input', { bubbles: true }))
  field.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  expect(await project.view('c.md')).toBe(view)
  await vi.waitFor(() => expect(view.contentDOM.getAttribute('aria-label')).toBe('c.md'))
  expect(undo(view)).toBe(true)
  expect(view.state.doc.toString()).toBe('one')
})

it('a write the assistant stages is one undoable edit in the file’s own line ending', async () => {
  const project = await open('a.txt', '\uFEFFone\r\ntwo')
  const view = await project.view()
  await project.project().read('a.txt')
  await project.project().stage('a.txt', 'three\nfour')
  flushSync()
  expect(view.state.doc.line(2).text).toBe('four')
  expect(project.project().active!.text).toBe('\uFEFFthree\r\nfour')
  undo(view)
  expect(project.project().active!.edited).toBe(false)
})
