// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Notes: text typed as soon as the note popup focuses its
// text area is the note, also before the popup's first update (patches/@univerjs%2Fsheets-note-ui).
import { afterEach, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'
import { BehaviorSubject } from 'rxjs'
import { ICommandService, IConfigService, Injector, LocaleService } from '@univerjs/core'
import { IRenderManagerService } from '@univerjs/engine-render'
import { SheetsNote, SheetsNoteModel, SheetsNotePopupService } from '@univerjs/preset-sheets-note'
import { RediContext } from '@univerjs/ui'

interface Note {
  id: string
  note: string
  width: number
  height: number
}

const location = { unitId: 'book', subUnitId: 'sheet', row: 1, col: 1, trigger: 'keyboard' }
let root: Root | undefined

afterEach(() => {
  root?.unmount()
  root = undefined
  document.body.textContent = ''
  vi.unstubAllGlobals()
})

/** The popup on B2 of a sheet whose B2 holds `saved`; returns its text area and the saved notes. */
function openPopup(saved?: Note) {
  const writes: Note[] = []
  const injector = new Injector([
    [SheetsNoteModel, { useValue: { getNote: () => saved } }],
    [LocaleService, { useValue: { t: (key: string) => key } }],
    [IRenderManagerService, { useValue: { getRenderById: () => null } }],
    [SheetsNotePopupService, { useValue: { hidePopup: () => {} } }],
    [
      IConfigService,
      {
        useValue: {
          getConfig: () => undefined,
          subscribeConfigValue$: () => new BehaviorSubject(undefined),
        },
      },
    ],
    [
      ICommandService,
      {
        useValue: {
          syncExecuteCommand: (_id: string, params: { note: Note }) => writes.push(params.note),
        },
      },
    ],
  ])
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  const host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  // a synchronous first render, as when the popup opens on a key press; React's next update
  // waits for its scheduler, which a busy page delays
  flushSync(() =>
    root!.render(
      createElement(
        RediContext.Provider,
        { value: { injector } },
        createElement(SheetsNote, { popup: { extraProps: { location } } } as never),
      ),
    ),
  )
  return { textarea: host.querySelector('textarea')!, writes }
}

/** Types `text` at the end of the text area, as a key press does. */
function type(textarea: HTMLTextAreaElement, text: string) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  setValue.call(textarea, textarea.value + text)
  textarea.dispatchEvent(new Event('input', { bubbles: true }))
}

const debounced = () => new Promise((resolve) => setTimeout(resolve, 400))

it('text typed as the note popup focuses is kept', async () => {
  const { textarea, writes } = openPopup()
  type(textarea, 'checked')
  await debounced()
  expect(textarea.value).toBe('checked')
  expect(writes.at(-1)?.note).toBe('checked')

  const { textarea: existing, writes: edits } = openPopup({
    id: 'n1',
    note: 'old',
    width: 160,
    height: 72,
  })
  expect(existing.value).toBe('old')
  type(existing, ' and new')
  await debounced()
  expect(existing.value).toBe('old and new')
  expect(edits.at(-1)).toEqual({ id: 'n1', note: 'old and new', width: 160, height: 72 })
})
