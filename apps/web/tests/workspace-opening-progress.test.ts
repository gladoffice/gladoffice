// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// While a tab opens, the shell covers it with its loading screen, unless the editor shows
// its own opening progress (docs/spec/shell.md, Opening): a Docs file converting through
// the office converter shows its phase and Cancel. An editor that mounted while its file
// still loads, and then cannot open it, gets the failure panel. Code not in the browser yet
// is downloaded first, with its share shown after 300 ms; a download that keeps moving
// never trips the 15 s limit.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  EditorNotReadyError,
  type EditorContext,
  type EditorHandle,
  type OfficeFile,
} from '@gladoffice/platform'

const f = vi.hoisted(() => ({
  settings: {
    get: vi.fn(async (_key: string, fallback: unknown) => fallback),
    set: vi.fn(async () => {}),
  },
  autosave: {
    put: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    get: vi.fn(async (): Promise<unknown> => undefined),
    list: vi.fn(async () => []),
  },
  files: {
    save: vi.fn(async (file: unknown) => file),
    export: vi.fn(),
    recent: vi.fn(async () => []),
    lastSaveResult: vi.fn(),
    get: vi.fn(async () => undefined),
  },
  askSaveFormat: vi.fn(),
  notify: vi.fn(),
  downloadEditor: vi.fn(async (_kind: string, _onProgress: (share: number) => void) => {}),
}))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: { settings: f.settings, autosave: f.autosave, files: f.files },
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: f.notify }))
vi.mock('../src/lib/dialogs.svelte', () => ({
  askClose: vi.fn(async () => 'discard'),
  askGesture: vi.fn(),
  askSaveGesture: vi.fn(),
  askSaveFormat: f.askSaveFormat,
}))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../src/i18n/runtime.svelte', () => ({
  t: (key: string, params?: { error?: string }) =>
    params?.error ? `${key}: ${params.error}` : key,
  currentLang: () => 'en',
}))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: f.downloadEditor,
}))

let workspace: typeof import('../src/lib/workspace.svelte')
const file: OfficeFile = {
  id: 'legacy',
  name: 'Legacy.rtf',
  bytes: new Uint8Array([123]),
  mimeType: 'application/rtf',
  lastModified: 1,
}

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  workspace = await import('../src/lib/workspace.svelte')
})
afterEach(async () => {
  for (const tab of [...workspace.workspace.tabs]) await workspace.closeTab(tab)
  vi.unstubAllGlobals()
})

it("an editor's own opening progress lifts the loading screen until it ends", async () => {
  const tab = workspace.createTab('docs', file)
  let context!: EditorContext
  let finish!: () => void
  const mounting = workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, ctx: EditorContext): Promise<EditorHandle> => {
      context = ctx
      ctx.onOpeningProgress?.(true)
      await new Promise<void>((resolve) => (finish = resolve))
      ctx.onOpeningProgress?.(false)
      return { save: vi.fn(), dispose: vi.fn() }
    },
  }))
  await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
  expect(context.onOpeningProgress).toBeTypeOf('function')
  expect(tab.mounted).toBe(false)
  expect(tab.openingProgress).toBe(true)
  finish()
  await mounting
  expect(tab.mounted).toBe(true)
  expect(tab.openingProgress).toBe(false)
})

it('an opened editor fetches its likely parts once it has mounted', async () => {
  const { prefetchEditor } = await import('../src/prefetch')
  const tab = workspace.createTab('docs', file)
  // opening downloads only what the editor opens with (downloadEditor)
  expect(prefetchEditor).not.toHaveBeenCalled()
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (): Promise<EditorHandle> => ({ save: vi.fn(), dispose: vi.fn() }),
  }))
  expect(tab.mounted).toBe(true)
  expect(prefetchEditor).toHaveBeenCalledExactlyOnceWith('docs')
})

it('an editor that loads after the 15 s limit clears its failure panel', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  const tab = workspace.createTab('docs', file)
  vi.advanceTimersByTime(15_000)
  vi.useRealTimers()
  // the panel says the editor did not load, in the current language
  expect(tab.failure).toBe(true)
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (): Promise<EditorHandle> => ({ save: vi.fn(), dispose: vi.fn() }),
  }))
  expect(tab.mounted).toBe(true)
  expect(tab.failure).toBeUndefined()
})

it('an opening that never ends gets the failure panel, and one that ends after all removes it', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    const tab = workspace.createTab('docs', file)
    let context!: EditorContext
    let finish!: () => void
    const mounting = workspace.mountInPage(tab, document.createElement('div'), async () => ({
      mountEditor: async (_container: HTMLElement, ctx: EditorContext): Promise<EditorHandle> => {
        context = ctx
        await new Promise<void>((resolve) => (finish = resolve))
        return { save: vi.fn(), dispose: vi.fn() }
      },
    }))
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
    // a password prompt waits for the user as long as the user likes
    context.onOpeningProgress?.(true)
    vi.advanceTimersByTime(600_000)
    expect(tab.failure).toBeUndefined()
    context.onOpeningProgress?.(false)
    vi.advanceTimersByTime(179_000)
    expect(tab.failure).toBeUndefined()
    // Save As asked for meanwhile is not carried out minutes later
    tab.saveOnMount = true
    vi.advanceTimersByTime(1000)
    expect(tab.failure).toBe(true)
    expect(tab.failureSlow).toBe(true)
    expect(tab.saveOnMount).toBeUndefined()
    // a prompt that comes after all can be answered
    context.onOpeningProgress?.(true)
    expect(tab.failure).toBeUndefined()
    context.onOpeningProgress?.(false)
    vi.advanceTimersByTime(180_000)
    expect(tab.failureSlow).toBe(true)
    finish()
    await mounting
    expect(tab.mounted).toBe(true)
    expect(tab.failure).toBeUndefined()
  } finally {
    vi.useRealTimers()
  }
})

it('an opening that fails after three minutes no longer says it may open, and Try again keeps the source files', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    const tab = workspace.createTab('pdf')
    tab.sources = [file]
    let fail!: (error: Error) => void
    const mounting = workspace.mountInPage(tab, document.createElement('div'), async () => ({
      mountEditor: () => new Promise<EditorHandle>((_resolve, reject) => (fail = reject)),
    }))
    await vi.waitFor(() => expect(fail).toBeTypeOf('function'))
    vi.advanceTimersByTime(180_000)
    expect(tab.failureSlow).toBe(true)
    fail(new TypeError('Failed to fetch dynamically imported module: /x.js'))
    await mounting
    expect(tab.failure).toBe(true)
    expect(tab.failureSlow).toBe(false)
    workspace.retryTab(tab)
    await vi.waitFor(() => expect(workspace.workspace.tabs).not.toContain(tab))
    expect(workspace.workspace.tabs.at(-1)!.sources).toEqual([file])
  } finally {
    vi.useRealTimers()
  }
})

it('an editor whose file fails to open after mounting shows the failure panel and never saves', async () => {
  const tab = workspace.createTab('docs', file)
  let context!: EditorContext
  // the document is still opening: the editor declines every capture
  const save = vi.fn(async () => {
    throw new EditorNotReadyError('Docs is still opening')
  })
  const dispose = vi.fn()
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, ctx: EditorContext): Promise<EditorHandle> => {
      context = ctx
      return { save, dispose }
    },
  }))
  expect(tab.mounted).toBe(true)
  expect(tab.failure).toBeUndefined()
  // a recovery capture while opening is retried later, never reported
  await workspace.autosave(tab)
  expect(f.notify).not.toHaveBeenCalled()
  // a user save says "not ready" in the user's language, not the editor's text
  expect(await workspace.saveTab(tab)).toBe(false)
  expect(f.notify).toHaveBeenCalledTimes(1)
  expect((f.notify.mock.calls[0] as unknown[])[0]).toBeTypeOf('function')
  expect(((f.notify.mock.calls[0] as unknown[])[0] as () => string)()).toBe(
    'saveFailed: editorNotReady',
  )
  expect(context.onOpenFailed).toBeTypeOf('function')
  context.onOpenFailed!('FR fichier endommagé')
  expect(tab.failure).toBe('FR fichier endommagé')
  expect(tab.mounted).toBe(false)
  // nothing marks a tab that failed to open dirty
  context.onDirty(true)
  expect(tab.dirty).toBe(false)
  save.mockClear()
  expect(await workspace.saveTab(tab)).toBe(false)
  await workspace.autosave(tab)
  expect(save).not.toHaveBeenCalled()
  expect(f.files.save).not.toHaveBeenCalled()
  expect(f.autosave.put).not.toHaveBeenCalled()
})

it('a file past what its editor can open is refused before the editor loads', async () => {
  const load = vi.fn(async () => ({
    mountEditor: async (): Promise<EditorHandle> => ({ save: vi.fn(), dispose: vi.fn() }),
  }))
  const open = async (kind: 'code' | 'pdf' | 'music', mib: number, start = '{ ') => {
    const bytes = Uint8Array.from(start, (char) => char.charCodeAt(0))
    const tab = workspace.createTab(kind, { ...file, id: `${kind}${mib}${start}`, bytes })
    Object.defineProperty(tab.opens!.bytes, 'byteLength', { value: mib * 2 ** 20 })
    await workspace.mountInPage(tab, document.createElement('div'), load)
    return tab
  }
  for (const [kind, most] of [
    ['code', 256],
    ['pdf', 1024],
    ['music', 64],
  ] as const) {
    const refused = await open(kind, most + 1)
    expect(refused.failure, kind).toBe('errorFileTooLarge')
    expect(refused.failureInput, kind).toBe(true)
    expect(refused.mounted, kind).toBe(false)
  }
  expect(load).not.toHaveBeenCalled()
  expect((await open('code', 256)).mounted).toBe(true)
  // a music package is a zip, whose reader has its own limits
  expect((await open('music', 200, 'PK')).mounted).toBe(true)
})

it('a late mounted report never clears an editor failure message', async () => {
  const tab = workspace.createTab('docs', file)
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, ctx: EditorContext): Promise<EditorHandle> => {
      // the file fails before the host reports the mount
      ctx.onOpenFailed?.('FR fichier endommagé')
      return { save: vi.fn(), dispose: vi.fn() }
    },
  }))
  expect(tab.failure).toBe('FR fichier endommagé')
  expect(tab.mounted).toBe(false)
})

it("a page editor's browser limit reaches the panel as a limit", async () => {
  const { BrowserLimitError } = await import('@gladoffice/platform')
  const tab = workspace.createTab('image', { ...file, name: 'shelf.heic' })
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (): Promise<EditorHandle> => {
      throw new BrowserLimitError('This browser cannot open HEIC images.')
    },
  }))
  expect(tab.failure).toBe('This browser cannot open HEIC images.')
  expect(tab.failureLimit).toBe(true)
  // an editor's own failure stays a fault, with Try again and the report
  const other = workspace.createTab('docs', file)
  await workspace.mountInPage(other, document.createElement('div'), async () => ({
    mountEditor: async (): Promise<EditorHandle> => {
      throw new Error('broken')
    },
  }))
  expect(other.failureLimit).toBe(false)
  expect(other.failureInput).toBe(false)
  // a password not given, no connection for the converter: told, not reported
  const refused = workspace.createTab('sheets', file)
  await workspace.mountInPage(refused, document.createElement('div'), async () => ({
    mountEditor: async (): Promise<EditorHandle> => {
      throw Object.assign(new Error('It needs its password.'), { input: true })
    },
  }))
  expect(refused.failure).toBe('It needs its password.')
  expect(refused.failureInput).toBe(true)
})

/** The next tab's download, reported and finished by the test. */
function controlledDownload() {
  let report!: (share: number) => void
  let finish!: () => void
  f.downloadEditor.mockImplementationOnce(async (_kind, onProgress) => {
    report = onProgress
    await new Promise<void>((resolve) => (finish = resolve))
  })
  return { report: (share: number) => report(share), finish: () => finish() }
}
const editorModule = async () => ({
  mountEditor: async (): Promise<EditorHandle> => ({ save: vi.fn(), dispose: vi.fn() }),
})

it('the opening download waits 300 ms before showing its share and clears it when it ends', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  const download = controlledDownload()
  const tab = workspace.createTab('code', file)
  download.report(0.02)
  vi.advanceTimersByTime(250)
  download.report(0.1)
  vi.advanceTimersByTime(49)
  expect(tab.download).toBeUndefined()
  expect(tab.status).toBe('statusOpening')
  vi.advanceTimersByTime(1)
  expect(tab.download).toBe(0.1)
  download.report(0.45)
  expect(tab.download).toBe(0.45)
  // the tab's description carries the share in place of "Opening…"
  expect(tab.status).toBe('downloadingEditor 45%')
  // an in-page editor starts once its code is downloaded
  const load = vi.fn(editorModule)
  const mounting = workspace.mountInPage(tab, document.createElement('div'), load)
  await Promise.resolve()
  expect(load).not.toHaveBeenCalled()
  download.finish()
  vi.useRealTimers()
  await mounting
  expect(load).toHaveBeenCalledOnce()
  expect(tab.download).toBeUndefined()
  expect(tab.mounted).toBe(true)
})

it('a download about to end never shows its share', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  const download = controlledDownload()
  const tab = workspace.createTab('code', file)
  // half done in 300 ms: about 300 ms to go
  vi.advanceTimersByTime(250)
  download.report(0.5)
  vi.advanceTimersByTime(50)
  expect(tab.download).toBeUndefined()
  vi.advanceTimersByTime(100)
  download.report(0.9)
  expect(tab.download).toBeUndefined()
  download.finish()
  await tab.downloaded
  vi.useRealTimers()
  expect(tab.download).toBeUndefined()
})

it('a download with no bytes yet shows its empty bar after a second', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  const download = controlledDownload()
  const tab = workspace.createTab('code', file)
  download.report(0)
  vi.advanceTimersByTime(999)
  expect(tab.download).toBeUndefined()
  vi.advanceTimersByTime(1)
  vi.useRealTimers()
  expect(tab.download).toBe(0)
  download.finish()
})

it('a download that ends within 300 ms shows nothing', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  const download = controlledDownload()
  const tab = workspace.createTab('code', file)
  download.report(1)
  download.finish()
  await tab.downloaded
  vi.advanceTimersByTime(1000)
  vi.useRealTimers()
  expect(tab.download).toBeUndefined()
})

it('a download that keeps moving outlives the 15 s limit', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  const download = controlledDownload()
  const tab = workspace.createTab('code', file)
  for (let step = 1; step <= 6; step++) {
    vi.advanceTimersByTime(10_000)
    download.report(step / 10)
  }
  vi.useRealTimers()
  expect(tab.failure).toBeUndefined()
  download.finish()
  await workspace.mountInPage(tab, document.createElement('div'), editorModule)
  expect(tab.mounted).toBe(true)
})

it('a download that stops moving trips the 15 s limit', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  const download = controlledDownload()
  const tab = workspace.createTab('code', file)
  vi.advanceTimersByTime(10_000)
  download.report(0.2)
  vi.advanceTimersByTime(14_999)
  expect(tab.failure).toBeUndefined()
  vi.advanceTimersByTime(1)
  vi.useRealTimers()
  expect(tab.failure).toBe(true)
  download.finish()
})

it('a finished page download restarts the 15 s limit', async () => {
  // a slow connection: the editor's files wait behind the page's own, which still finish
  let finished!: (list: { getEntries(): unknown[] }) => void
  vi.stubGlobal(
    'PerformanceObserver',
    class {
      constructor(callback: typeof finished) {
        finished = callback
      }
      observe() {}
      disconnect() {}
    },
  )
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  const download = controlledDownload()
  const tab = workspace.createTab('code', file)
  vi.advanceTimersByTime(10_000)
  finished({ getEntries: () => [{ name: 'https://gladoffice.test/assets/home.js' }] })
  vi.advanceTimersByTime(10_000)
  expect(tab.failure).toBeUndefined()
  vi.advanceTimersByTime(5_000)
  vi.useRealTimers()
  expect(tab.failure).toBe(true)
  download.finish()
})

it('an editor whose code failed to load shows the connection text', async () => {
  const tab = workspace.createTab('code', file)
  await workspace.mountInPage(tab, document.createElement('div'), async () => {
    throw new TypeError(
      'Failed to fetch dynamically imported module: https://gladoffice.test/assets/code-A.js',
    )
  })
  // the panel's own "check your connection" text, not the browser's
  expect(tab.failure).toBe(true)
  expect(tab.mounted).toBe(false)
  // the browser's own words go only into Copy error details
  expect(tab.failureMessage).toBe(
    'Failed to fetch dynamically imported module: https://gladoffice.test/assets/code-A.js',
  )
})
