// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The desktop app's quick bar (docs/spec/desktop.md, Quick bar and file manager menus).
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { fireEvent } from '@testing-library/dom'
import QuickBar from '../../src/quickbar/QuickBar.svelte'
import type { ConvertEngine } from '../../src/convert-engine'
import type { QuickBarBridge } from '../../src/quickbar/bridge'

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
})

function fakeBridge(names: string[]) {
  const listeners = new Map<string, (payload: unknown) => void>()
  const calls: [string, unknown, Uint8Array | undefined][] = []
  const files = () => names.map((name, index) => ({ index: index + 3, name, size: 1 }))
  const bridge: QuickBarBridge = {
    async call(command, args, body) {
      calls.push([command, args, body])
      if (command === 'files') return files()
      if (command === 'read') return new Uint8Array([7])
      if (command === 'write')
        return { id: 0, name: (args as { name: string }).name.replace('.', ' (2).') }
      return undefined
    },
    on(event, listener) {
      listeners.set(event, listener)
      return () => listeners.delete(event)
    },
    add: () => [],
  }
  return { bridge, calls, listeners }
}

function show(bridge: QuickBarBridge, engine: ConvertEngine) {
  const target = document.createElement('div')
  document.body.append(target)
  component = mount(QuickBar, {
    target,
    props: { bridge, engine: async () => engine, recentFiles: async () => [] },
  })
  flushSync()
  return target
}

const field = (target: HTMLElement) => target.querySelector<HTMLInputElement>('[role="combobox"]')!

it('the quick bar converts its file and lists the result with Open and Show in folder', async () => {
  const { bridge, calls } = fakeBridge(['report.docx'])
  const engine: ConvertEngine = {
    convertFiles: vi.fn<ConvertEngine['convertFiles']>(async (jobs) => ({
      files: [{ name: 'report.pdf', bytes: new Uint8Array([1, 2]), mimeType: 'application/pdf' }],
      skipped: [],
      notes: [{ text: 'Fonts were substituted.', count: 1 }],
      canceled: false,
      ...(jobs[0]!.choice!.target.ext === 'pdf' ? {} : { files: [] }),
    })),
    convertedOutput: vi.fn(),
  }
  const target = show(bridge, engine)
  await vi.waitFor(() =>
    expect(target.querySelector('[data-quickbar-files]')?.textContent).toContain('report.docx'),
  )
  // the most useful target is first and highlighted
  const first = target.querySelector('[role="option"]')!
  expect(first.getAttribute('aria-selected')).toBe('true')
  expect(first.textContent).toContain('Convert to')
  expect(field(target).getAttribute('aria-activedescendant')).toBe(first.id)
  fireEvent.input(field(target), { target: { value: 'pdf' } })
  flushSync()
  fireEvent.keyDown(field(target), { key: 'Enter' })
  await vi.waitFor(() => expect(target.querySelector('[data-quickbar-results]')).not.toBeNull())
  const [job] = vi.mocked(engine.convertFiles).mock.calls[0]![0]
  expect(job!.file.name).toBe('report.docx')
  expect(job!.choice!.target.ext).toBe('pdf')
  // written beside its source through the main process, never by the page
  const write = calls.find(([command]) => command === 'write')!
  expect(calls.find(([command]) => command === 'read')![1]).toEqual({ index: 3 })
  expect(write[1]).toEqual({ index: 3, name: 'report.pdf' })
  expect(write[2]).toEqual(new Uint8Array([1, 2]))
  const row = target.querySelector('[data-quickbar-results] li')!
  expect(row.textContent).toContain('report (2).pdf')
  const [open, reveal] = row.querySelectorAll('button')
  expect(document.activeElement).toBe(open)
  fireEvent.click(open!)
  fireEvent.click(reveal!)
  expect(calls.filter(([command]) => /_result$/.test(command))).toEqual([
    ['open_result', { id: 0 }, undefined],
    ['reveal_result', { id: 0 }, undefined],
  ])
  expect(target.textContent).toContain('Fonts were substituted.')
})

it('Esc cancels a running conversion, then closes the bar', async () => {
  const { bridge, calls, listeners } = fakeBridge(['a.docx', 'b.docx'])
  let release = () => {}
  const engine: ConvertEngine = {
    convertFiles: vi.fn<ConvertEngine['convertFiles']>(
      (_jobs, { signal }) =>
        new Promise((resolve) => {
          release = () =>
            resolve({ files: [], skipped: [], notes: [], canceled: !!signal?.aborted })
          signal?.addEventListener('abort', () => release())
        }),
    ),
    convertedOutput: vi.fn(),
  }
  const target = show(bridge, engine)
  await vi.waitFor(() =>
    expect(target.querySelector('[data-quickbar-files]')?.textContent).toContain('2'),
  )
  fireEvent.keyDown(field(target), { key: 'Enter' })
  await vi.waitFor(() => expect(target.textContent).toContain('Converting 1 of 2'))
  // files given meanwhile wait until the conversion is done
  listeners.get('quickbar-files')!([{ index: 9, name: 'later.pdf', size: 1 }])
  flushSync()
  expect(target.querySelector('[data-quickbar-files]')?.textContent).toContain('2')
  // the shortcut pressed again neither closes the bar (and the app with it) nor cancels
  listeners.get('quickbar-toggle')!(null)
  expect(target.textContent).toContain('Converting 1 of 2')
  expect(calls.some(([command]) => command === 'hide')).toBe(false)
  fireEvent.keyDown(window, { key: 'Escape' })
  await vi.waitFor(() => expect(target.textContent).toContain('Canceled.'))
  expect(target.querySelector('[data-quickbar-files]')?.textContent).toContain('later.pdf')
  // the second file never started, nothing was written, the bar stays open
  expect(engine.convertFiles).toHaveBeenCalledTimes(1)
  expect(calls.some(([command]) => command === 'write' || command === 'hide')).toBe(false)
  fireEvent.keyDown(window, { key: 'Escape' })
  await vi.waitFor(() => expect(calls.some(([command]) => command === 'hide')).toBe(true))
  expect(calls.some(([command]) => command === 'clear')).toBe(true)
})

it('the shortcut pressed again closes an idle bar', () => {
  const { bridge, calls, listeners } = fakeBridge([])
  show(bridge, { convertFiles: vi.fn(), convertedOutput: vi.fn() })
  listeners.get('quickbar-toggle')!(null)
  expect(calls.some(([command]) => command === 'hide')).toBe(true)
})

it('Enter and Escape of an input method run nothing and close nothing', async () => {
  const { bridge, calls } = fakeBridge(['report.docx'])
  const engine: ConvertEngine = { convertFiles: vi.fn(), convertedOutput: vi.fn() }
  const target = show(bridge, engine)
  await vi.waitFor(() =>
    expect(target.querySelector('[role="option"]')?.textContent).toContain('Convert to'),
  )
  for (const key of ['Enter', 'Escape'])
    for (const composing of [{ isComposing: true }, { keyCode: 229 }])
      fireEvent.keyDown(field(target), { key, ...composing })
  flushSync()
  expect(target.querySelector('[role="option"]')).not.toBeNull()
  expect(target.querySelector('.quickbar-progress')).toBeNull()
  expect(calls.map(([command]) => command)).toEqual(['files'])
})

it('files given while the bar lists others offer no conversion until their own plans are read', async () => {
  const { bridge, listeners } = fakeBridge(['photo.png'])
  const call = bridge.call
  bridge.call = (command, args, body) =>
    command === 'read' ? new Promise(() => {}) : call(command, args, body)
  const engine: ConvertEngine = { convertFiles: vi.fn(), convertedOutput: vi.fn() }
  const target = show(bridge, engine)
  await vi.waitFor(() =>
    expect(target.querySelector('[role="option"]')?.textContent).toContain('Convert to'),
  )
  // a large document whose kind is still being read
  listeners.get('quickbar-files')!([{ index: 9, name: 'deck.glad', size: 1 }])
  flushSync()
  expect(target.querySelector('[data-quickbar-files]')?.textContent).toContain('deck.glad')
  const options = [...target.querySelectorAll('[role="option"]')].map((o) => o.textContent)
  expect(options.some((text) => text?.includes('Convert to'))).toBe(false)
})
