// SPDX-License-Identifier: Apache-2.0
// The Project panel against files another program changes (docs/spec/editors/code-text.md,
// Project folder).
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { EditorView } from '@codemirror/view'
import type { Platform } from '@gladoffice/platform'
import ProjectPanel from '../src/project/ProjectPanel.svelte'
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

async function open(name: string, content: string) {
  const files = new Map([[name, bytes(content)]])
  const confirm = vi.fn(async () => false)
  const platform = {
    files: { canSaveFolders: () => true, pickProjectFolder: async () => folder(files) },
    dialogs: { confirm },
  } as unknown as Platform
  const target = document.body.appendChild(document.createElement('div'))
  const panel = mount(ProjectPanel, { target, props: { platform, strings: en as CodeStrings } })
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
  const view = async () =>
    EditorView.findFromDOM(await element(`[data-project-text="${name}"] .cm-editor`))!
  const openFile = async () => (await element(`[data-project-path="${name}"]`)).click()
  ;(await element('.code-project-open')).click()
  await openFile()
  return {
    confirm,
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
