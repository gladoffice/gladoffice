// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'

vi.mock('../../src/lib/workspace.svelte', () => ({
  acceptDroppedFiles: vi.fn(),
  acceptDroppedFolders: vi.fn(),
}))

import DropOverlay from '../../src/components/DropOverlay.svelte'
import { acceptDroppedFiles, acceptDroppedFolders } from '../../src/lib/workspace.svelte'

let component: ReturnType<typeof mount> | undefined

afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  vi.clearAllMocks()
})

/** A file drag event, as the browser fires it. */
function fileDrag(type: string, target: EventTarget, files: File[] = []): DragEvent {
  const event = new Event(type, { bubbles: true, cancelable: true }) as DragEvent
  Object.defineProperty(event, 'dataTransfer', {
    value: { types: ['Files'], files, dropEffect: 'none' },
  })
  target.dispatchEvent(event)
  flushSync()
  return event
}

function show(markup = '') {
  document.body.innerHTML = markup
  const target = document.createElement('div')
  document.body.append(target)
  component = mount(DropOverlay, { target })
  flushSync()
  return document.querySelector<HTMLElement>('#drop-overlay')!
}

it('shell drop overlay lets a drop reach a file drop zone', () => {
  const overlay = show('<a id="zone" data-file-drop>PDF</a><p id="page">page</p>')
  const zone = document.querySelector('#zone')!
  const zoneDrop = vi.fn((event: Event) => event.preventDefault())
  zone.addEventListener('drop', zoneDrop)

  fileDrag('dragenter', document.querySelector('#page')!)
  // shown, but drags pass through to the page below
  expect(overlay.hidden).toBe(false)
  expect(overlay.classList.contains('pass-through')).toBe(true)

  fileDrag('dragenter', zone)
  fileDrag('dragover', zone)
  expect(overlay.classList.contains('over-zone')).toBe(true)
  const file = new File(['x'], 'a.png', { type: 'image/png' })
  fileDrag('drop', zone, [file])
  expect(zoneDrop).toHaveBeenCalledOnce()
  // the zone took the files: the window does not open them as well
  expect(acceptDroppedFiles).not.toHaveBeenCalled()
  expect(overlay.hidden).toBe(true)

  // a drop anywhere else still opens the files
  fileDrag('dragenter', document.querySelector('#page')!)
  fileDrag('dragover', document.querySelector('#page')!)
  expect(overlay.classList.contains('over-zone')).toBe(false)
  fileDrag('drop', document.querySelector('#page')!, [file])
  expect(acceptDroppedFiles).toHaveBeenCalledWith([file])
})

it('without a file drop zone the overlay catches the drag as before', () => {
  const overlay = show('<p id="page">page</p>')
  fileDrag('dragenter', document.querySelector('#page')!)
  expect(overlay.hidden).toBe(false)
  expect(overlay.classList.contains('pass-through')).toBe(false)
  const file = new File(['x'], 'a.docx')
  fileDrag('drop', overlay, [file])
  expect(acceptDroppedFiles).toHaveBeenCalledWith([file])
  expect(overlay.hidden).toBe(true)
})

it("a file drop zone inside the active editor's frame lets drags through the overlay", () => {
  const overlay = show('<iframe id="editor"></iframe>')
  const frame = document.querySelector<HTMLIFrameElement>('#editor')!
  const inner = frame.contentDocument!
  inner.body.innerHTML = '<div id="inner-zone" data-file-drop>pages</div>'
  fileDrag('dragenter', document.body)
  expect(overlay.classList.contains('pass-through')).toBe(true)
  // the pointer moved into the frame: the shell sees it leave, the frame sees it enter
  fileDrag('dragleave', document.body)
  fileDrag('dragenter', inner.querySelector('#inner-zone')!)
  fileDrag('dragover', inner.querySelector('#inner-zone')!)
  expect(overlay.classList.contains('over-zone')).toBe(true)
})

it('a dropped package folder opens from its handle, apart from the files (docs/spec/gladdoc.md)', () => {
  const overlay = show('<p id="page">page</p>')
  fileDrag('dragenter', document.querySelector('#page')!)
  const handle = { kind: 'directory', name: 'Report.gladdoc' }
  const file = new File(['x'], 'a.docx')
  const event = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent
  Object.defineProperty(event, 'dataTransfer', {
    value: {
      types: ['Files'],
      files: [file, new File([], 'Report.gladdoc')],
      items: [
        { kind: 'file', webkitGetAsEntry: () => ({ isDirectory: false, name: 'a.docx' }) },
        {
          kind: 'file',
          webkitGetAsEntry: () => ({ isDirectory: true, name: 'Report.gladdoc' }),
          getAsFileSystemHandle: async () => handle,
        },
      ],
    },
  })
  overlay.dispatchEvent(event)
  flushSync()
  expect(acceptDroppedFiles).toHaveBeenCalledWith([file])
  expect(acceptDroppedFolders).toHaveBeenCalledOnce()
  return expect(vi.mocked(acceptDroppedFolders).mock.calls[0]![0][0]).resolves.toBe(handle)
})
