// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { act, createElement, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import { ICommandService, IUndoRedoService } from '@univerjs/core'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { installCutoutCanvas, cutoutPng } from '../../../packages/cutout/tests/canvas'
import { queueVisualInstall } from '../src/renderer/univer-sync'
import type { EditorLink, OfficeFile } from '@gladoffice/platform'
import {
  applyShapeEdit,
  visualPresent,
  type VisualSyncContext,
} from '../src/renderer/visual-edit-sync'
import {
  createEditJournal,
  recordVisualAdd,
  recordVisualEdit,
  toSaveVisualEdits,
  toSaveVisualAdds,
} from '../src/renderer/edit-journal'
import type { WorkbookVisualObject } from '../src/shared/desktop-api'
import type { LazyWorkbookState, UniverRuntime } from '../src/renderer/univer-state'
import { setModuleLang } from '../src/renderer/i18n/locale'

const imageEditorMock = vi.hoisted(() => ({ openImageEditor: vi.fn() }))
vi.mock('@gladoffice/image-editor', () => imageEditorMock)

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})
async function rightClickReplacesPicture(label: string, finish: () => Promise<void>) {
  setModuleLang('en')
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  for (const added of [false, true]) {
    const visual: WorkbookVisualObject = {
      id: added ? 'added-image-1' : 'image-1',
      sheetId: 'sheet-1',
      kind: 'image',
      mediaDataUrl: 'data:image/png;base64,b3JpZ2luYWw=',
      mediaType: 'image/png',
      drawingPath: 'xl/drawings/drawing1.xml',
      drawingIndex: 0,
      anchor: {
        fromRow: 0,
        fromColumn: 0,
        fromRowOffset: 0,
        fromColumnOffset: 0,
        toRow: 4,
        toColumn: 4,
        toRowOffset: 0,
        toColumnOffset: 0,
      },
    }
    const journal = createEditJournal()
    if (added) recordVisualAdd(journal, visual)
    const state = {
      file: { sessionId: 'test', visuals: added ? [] : [visual] },
      editJournal: journal,
    } as unknown as LazyWorkbookState
    const host = document.body.appendChild(document.createElement('div'))
    const root = createRoot(host)
    const disposables = { current: [] as { dispose(): void }[] }
    const timer = { current: null as ReturnType<typeof setTimeout> | null }
    let handler!: (_accessor: unknown, params: { step: object; direction: string }) => boolean
    const steps: { step: object; direction: string }[] = []
    const worksheet = {
      getSheetId: () => 'sheet-1',
      getMaxRows: () => 100,
      getMaxColumns: () => 100,
      getColumnWidth: () => 80,
      getRowHeight: () => 20,
      getRange: () => ({}),
      getSheet: () => ({ getConfig: () => ({}) }),
      getSkeleton: () => undefined,
      addFloatDomToRange: () => ({ dispose() {} }),
    }
    const runtime = {
      univerAPI: {
        getActiveWorkbook: () => ({
          getId: () => 'wb',
          getSheetBySheetId: () => worksheet,
          getActiveSheet: () => worksheet,
          getSheets: () => [],
        }),
        registerComponent: (_key: string, view: ComponentType) => {
          act(() => root.render(createElement(view)))
          return { dispose() {} }
        },
      },
      univer: {
        __getInjector: () => ({
          get: (token: unknown) => {
            if (token === ICommandService)
              return {
                registerCommand: (command: { handler: typeof handler }) => {
                  handler = command.handler
                },
              }
            if (token === IUndoRedoService)
              return {
                pushUndoRedo: (step: { undoMutations: { params: (typeof steps)[number] }[] }) =>
                  steps.push(step.undoMutations[0]!.params),
              }
            return {
              getRenderById: () => ({
                mainComponent: {},
                engine: { getCanvasElement: () => host },
                with: () => ({ getCurrentParam: () => ({ sheetId: 'sheet-1' }) }),
              }),
            }
          },
        }),
      },
    } as unknown as UniverRuntime
    const ctx = {
      lazyWorkbookRef: { current: state },
      univerRef: { current: runtime },
      setMessage: vi.fn(),
      setPendingEdits: vi.fn(),
      refreshLazyVisuals: () =>
        queueVisualInstall(runtime, { current: state }, disposables, timer, undefined, undefined, {
          current: (id, changes) => applyShapeEdit(ctx, id, changes),
        }),
    } as unknown as VisualSyncContext
    try {
      ctx.refreshLazyVisuals(state)
      // the first install loads the visuals' code (editors.md, Sheets chrome, First open)
      await vi.waitFor(() => expect(host.querySelector('img')).not.toBeNull(), {
        timeout: 10_000,
      })
      await act(async () =>
        host
          .querySelector('img')!
          .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })),
      )
      const item = [...document.querySelectorAll<HTMLButtonElement>('button')].find(
        (button) => button.textContent === label,
      )
      expect(item).toBeDefined()
      await act(async () => item!.click())
      await finish()
      await vi.waitFor(() => expect(steps).toHaveLength(1))
      const saved = () =>
        added
          ? toSaveVisualAdds(journal)[0]!.image?.base64
          : (toSaveVisualEdits(journal)[0] as { image?: { base64: string } } | undefined)?.image
              ?.base64
      expect(saved()).toBe(cutoutPng.split(',')[1])
      await vi.waitFor(() => expect(host.querySelector('img')!.src).toBe(cutoutPng))
      expect(handler(null, steps[0]!)).toBe(true)
      expect(saved()).toBe(added ? visual.mediaDataUrl!.split(',')[1] : undefined)
      await vi.waitFor(() => expect(host.querySelector('img')!.src).toBe(visual.mediaDataUrl))
      expect(handler(null, { ...steps[0]!, direction: 'redo' })).toBe(true)
      expect(saved()).toBe(cutoutPng.split(',')[1])
      await vi.waitFor(() => expect(host.querySelector('img')!.src).toBe(cutoutPng))
    } finally {
      if (timer.current) clearTimeout(timer.current)
      for (const disposable of disposables.current) disposable.dispose()
      await act(async () => root.unmount())
      host.remove()
    }
  }
}
it('Sheets picture right-click removes the background and undo restores the picture', async () => {
  installCutoutCanvas()
  await rightClickReplacesPicture('Remove background', async () => {
    await vi.waitFor(() =>
      expect(document.querySelector('[data-cutout-method="colour"]')).not.toBeNull(),
    )
    flushSync(() =>
      document.querySelector<HTMLButtonElement>('[data-cutout-method="colour"]')!.click(),
    )
    flushSync(() => document.querySelector<HTMLButtonElement>('[data-cutout-apply]')!.click())
  })
})
it('Sheets picture right-click edits the picture and undo restores it', async () => {
  installCutoutCanvas()
  imageEditorMock.openImageEditor.mockImplementation(async () => ({
    blob: new Blob([Buffer.from(cutoutPng.split(',')[1]!, 'base64')], { type: 'image/png' }),
    width: 1,
    height: 1,
  }))
  await rightClickReplacesPicture('Edit image', async () => {
    await vi.waitFor(() => expect(imageEditorMock.openImageEditor).toHaveBeenCalled())
    expect(imageEditorMock.openImageEditor.mock.calls.at(-1)![0]).toMatchObject({
      src: 'data:image/png;base64,b3JpZ2luYWw=',
    })
  })
})
it('Sheets replaces the linked picture as one undoable change', async () => {
  installCutoutCanvas()
  const { linkHost } = await import('../src/renderer/link-host')
  const links: { file: OfficeFile; link: EditorLink }[] = []
  linkHost.openLinked = (file, link) => void links.push({ file, link })
  try {
    await rightClickReplacesPicture('Edit image in a new tab', async () => {
      await vi.waitFor(() => expect(links).toHaveLength(1))
      const { file, link } = links.pop()!
      expect(file).toMatchObject({ name: 'Image.png', mimeType: 'image/png' })
      expect(Buffer.from(file.bytes).toString()).toBe('original')
      const bytes = new Uint8Array(Buffer.from(cutoutPng.split(',')[1]!, 'base64'))
      expect(await link.save({ ...file, bytes })).toBe('saved')
    })
  } finally {
    linkHost.openLinked = undefined
  }
})
it('a linked picture that was deleted is gone; undoing the deletion brings it back', () => {
  const visual = {
    id: 'image-1',
    sheetId: 'sheet-1',
    kind: 'image',
    drawingPath: 'xl/drawings/drawing1.xml',
    drawingIndex: 0,
  } as WorkbookVisualObject
  const journal = createEditJournal()
  const state = {
    file: { visuals: [visual] },
    editJournal: journal,
  } as unknown as LazyWorkbookState
  expect(visualPresent(state, 'image-1')).toBe(true)
  recordVisualEdit(journal, visual, { remove: true })
  expect(visualPresent(state, 'image-1')).toBe(false)
  journal.visualEdits.delete('image-1')
  expect(visualPresent(state, 'image-1')).toBe(true)
  recordVisualAdd(journal, { ...visual, id: 'added-1' })
  expect(visualPresent(state, 'added-1')).toBe(true)
  expect(visualPresent(state, 'other')).toBe(false)
})
