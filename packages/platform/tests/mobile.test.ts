// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { PlatformCancelledError } from '../src/errors'
import {
  keepWhenStored,
  persistentStorageRequest,
  requestPersistentStorage,
  storageEstimate,
  webBackground,
  webShare,
  type ShareNavigator,
} from '../src/mobile'
import type { OfficeFile, PlatformStorage, StorageMutation } from '../src/types'

const file: OfficeFile = {
  id: 'a',
  name: 'Report.docx',
  bytes: new Uint8Array([1, 2, 3]),
  mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  lastModified: 1,
}

function abort(name: string): DOMException {
  return new DOMException('stopped', name)
}

describe('share', () => {
  it('shares a file through the system share sheet when the browser accepts files', async () => {
    const share = vi.fn(async (_data: ShareData) => {})
    const exportFile = vi.fn(async () => 'download' as const)
    const navigator: ShareNavigator = { canShare: () => true, share }
    const outcome = await webShare({ export: exportFile }, navigator).share(file, {
      title: 'Report',
      text: 'For you',
    })
    expect(outcome).toBe('shared')
    expect(exportFile).not.toHaveBeenCalled()
    const data = share.mock.calls[0]![0]
    expect(data.title).toBe('Report')
    expect(data.text).toBe('For you')
    const [shared] = data.files!
    expect(shared!.name).toBe('Report.docx')
    expect(shared!.type).toBe(file.mimeType)
    expect(new Uint8Array(await shared!.arrayBuffer())).toEqual(file.bytes)
  })

  it('a closed share sheet is cancelled, not exported', async () => {
    const exportFile = vi.fn(async () => 'download' as const)
    const navigator: ShareNavigator = {
      canShare: () => true,
      share: async () => {
        throw abort('AbortError')
      },
    }
    expect(await webShare({ export: exportFile }, navigator).share(file)).toBe('cancelled')
    expect(exportFile).not.toHaveBeenCalled()
  })

  it('share falls back to export when navigator.canShare refuses files', async () => {
    const share = vi.fn(async () => {})
    const exportFile = vi.fn(async () => 'download' as const)
    const navigator: ShareNavigator = { canShare: () => false, share }
    expect(await webShare({ export: exportFile }, navigator).share(file)).toBe('download')
    expect(share).not.toHaveBeenCalled()
    expect(exportFile).toHaveBeenCalledWith(file)
  })

  it('share falls back to export when the browser has no Web Share', async () => {
    const exportFile = vi.fn(async () => 'file-system' as const)
    expect(await webShare({ export: exportFile }, {}).share(file)).toBe('file-system')
    // canShare without share (or the reverse) is no file sharing either
    expect(await webShare({ export: exportFile }, { canShare: () => true }).share(file)).toBe(
      'file-system',
    )
    expect(await webShare({ export: exportFile }, undefined).share(file)).toBe('file-system')
    expect(exportFile).toHaveBeenCalledTimes(3)
  })

  it('share falls back to export when share fails otherwise', async () => {
    const exportFile = vi.fn(async () => 'picker-failed' as const)
    const navigator: ShareNavigator = {
      canShare: () => true,
      share: async () => {
        throw abort('NotAllowedError')
      },
    }
    expect(await webShare({ export: exportFile }, navigator).share(file)).toBe('picker-failed')
    const throwing: ShareNavigator = {
      canShare: () => {
        throw new TypeError('bad data')
      },
      share: async () => {},
    }
    expect(await webShare({ export: exportFile }, throwing).share(file)).toBe('picker-failed')
  })

  it('a cancelled fallback export is cancelled', async () => {
    const exportFile = vi.fn(async (): Promise<'download'> => {
      throw new PlatformCancelledError('Export')
    })
    expect(await webShare({ export: exportFile }, {}).share(file)).toBe('cancelled')
    const failing = vi.fn(async (): Promise<'download'> => {
      throw new Error('disk full')
    })
    await expect(webShare({ export: failing }, {}).share(file)).rejects.toThrow('disk full')
  })
})

describe('persistent storage', () => {
  /** a tab's sessionStorage, shared by the shell and its editor frames */
  const session = () => {
    const items = new Map<string, string>()
    return {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
    }
  }
  const memory = (): PlatformStorage & { writes: StorageMutation[][] } => {
    const writes: StorageMutation[][] = []
    return {
      writes,
      get: async () => undefined,
      all: async () => [],
      keys: async () => [],
      write: async (mutations) => void writes.push(mutations),
      update: async (_read, _keysOf, plan) => void writes.push(plan(undefined, [])),
    }
  }

  it('the web app asks for persistent storage', async () => {
    const persist = vi.fn(async () => true)
    const ask = persistentStorageRequest(
      { persisted: async () => false, persist },
      { fullScreen: () => false, session: session() },
    )
    const base = memory()
    const storage = keepWhenStored(base, ask)
    // deleting stores no user data
    await storage.write([{ store: 'settings', key: 'a', delete: true }])
    await vi.waitFor(() => expect(base.writes).toHaveLength(1))
    expect(persist).not.toHaveBeenCalled()
    // the first stored setting, recent file or recovery copy asks, once
    await storage.write([{ store: 'settings', key: 'a', value: { value: 1 } }])
    await vi.waitFor(() => expect(persist).toHaveBeenCalledTimes(1))
    await storage.update({ store: 'files', key: 'f' }, ['files'], () => [
      { store: 'files', key: 'f', value: 1 },
    ])
    await storage.write([{ store: 'autosaves', key: 'b', value: 2 }])
    expect(persist).toHaveBeenCalledTimes(1)
    expect(base.writes).toHaveLength(4)
    // already kept: never asked again
    const granted = vi.fn(async () => true)
    await persistentStorageRequest(
      { persisted: async () => true, persist: granted },
      { fullScreen: () => false, session: session() },
    )()
    expect(granted).not.toHaveBeenCalled()
    // browsers without the API are fine
    await expect(persistentStorageRequest(undefined)()).resolves.toBeUndefined()
  })

  it('it waits while something is full screen and asks once per tab', async () => {
    const persist = vi.fn(async () => true)
    const tab = session()
    let fullScreen = true
    const shell = persistentStorageRequest(
      { persisted: async () => false, persist },
      { fullScreen: () => fullScreen, session: tab },
    )
    await shell()
    expect(persist).not.toHaveBeenCalled()
    fullScreen = false
    await shell()
    expect(persist).toHaveBeenCalledTimes(1)
    // an editor frame of the same tab has asked already
    await persistentStorageRequest(
      { persisted: async () => false, persist },
      { fullScreen: () => false, session: tab },
    )()
    expect(persist).toHaveBeenCalledTimes(1)
    // without sessionStorage (blocked) each page asks once
    const blocked = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    const page = persistentStorageRequest(
      { persisted: async () => false, persist },
      { fullScreen: () => false, session: blocked },
    )
    await page()
    await page()
    expect(persist).toHaveBeenCalledTimes(2)
  })

  it('the persist request reports already persisted, granted, denied and unsupported', async () => {
    const persist = vi.fn(async () => true)
    expect(await requestPersistentStorage({ persisted: async () => true, persist })).toBe(
      'persisted',
    )
    expect(persist).not.toHaveBeenCalled()
    expect(await requestPersistentStorage({ persisted: async () => false, persist })).toBe(
      'granted',
    )
    expect(
      await requestPersistentStorage({ persisted: async () => false, persist: async () => false }),
    ).toBe('denied')
    expect(await requestPersistentStorage(undefined)).toBe('unsupported')
    expect(await requestPersistentStorage({} as StorageManager)).toBe('unsupported')
  })

  it('a failing persist request reads as denied', async () => {
    expect(
      await requestPersistentStorage({
        persisted: async () => false,
        persist: async () => {
          throw new Error('no')
        },
      }),
    ).toBe('denied')
  })

  it('the storage estimate reports usage and quota, or nothing without the API', async () => {
    expect(await storageEstimate({ estimate: async () => ({ usage: 10, quota: 100 }) })).toEqual({
      usage: 10,
      quota: 100,
    })
    expect(await storageEstimate({ estimate: async () => ({}) })).toBeUndefined()
    expect(
      await storageEstimate({
        estimate: async () => {
          throw new Error('no')
        },
      }),
    ).toBeUndefined()
    expect(await storageEstimate(undefined)).toBeUndefined()
  })
})

function page() {
  const window = new EventTarget()
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' as string })
  const hide = () => {
    document.visibilityState = 'hidden'
    document.dispatchEvent(new Event('visibilitychange'))
  }
  const show = () => {
    document.visibilityState = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
  }
  return { window, document, hide, show }
}

describe('background', () => {
  it('flush hooks run once on hiding, by visibilitychange or pagehide', () => {
    const { window, document, hide } = page()
    const flush = vi.fn()
    webBackground({ window, document }).onHidden(flush)
    hide()
    window.dispatchEvent(new Event('pagehide'))
    expect(flush).toHaveBeenCalledTimes(1)
    const other = page()
    const onPagehide = vi.fn()
    webBackground({ window: other.window, document: other.document }).onHidden(onPagehide)
    other.window.dispatchEvent(new Event('pagehide'))
    expect(onPagehide).toHaveBeenCalledTimes(1)
  })

  it('flush hooks run again after the page shows and stop after unsubscribing', () => {
    const { window, document, hide, show } = page()
    const flush = vi.fn()
    const stop = webBackground({ window, document }).onHidden(flush)
    hide()
    show()
    hide()
    expect(flush).toHaveBeenCalledTimes(2)
    window.dispatchEvent(new Event('pageshow'))
    window.dispatchEvent(new Event('pagehide'))
    expect(flush).toHaveBeenCalledTimes(3)
    show()
    stop()
    hide()
    window.dispatchEvent(new Event('pagehide'))
    expect(flush).toHaveBeenCalledTimes(3)
  })

  it('a failing flush hook does not stop the others', async () => {
    const { window, document, hide } = page()
    const background = webBackground({ window, document })
    const second = vi.fn()
    background.onHidden(() => {
      throw new Error('sync')
    })
    background.onHidden(() => Promise.reject(new Error('async')))
    background.onHidden(second)
    hide()
    await Promise.resolve()
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('keepAlive holds a Web Lock while the task runs and returns its result', async () => {
    const held: string[] = []
    const names: string[] = []
    const locks = {
      async request<T>(name: string, callback: () => Promise<T>): Promise<T> {
        names.push(name)
        held.push(name)
        try {
          return await callback()
        } finally {
          held.splice(held.indexOf(name), 1)
        }
      },
    }
    const { window, document } = page()
    const background = webBackground({ window, document, locks })
    let during: string[] = []
    const result = await background.keepAlive(async () => {
      during = [...held]
      return 42
    })
    expect(result).toBe(42)
    expect(during).toHaveLength(1)
    expect(held).toEqual([])
    // two tasks never wait for each other's lock
    await Promise.all([background.keepAlive(async () => 1), background.keepAlive(async () => 2)])
    expect(names).toHaveLength(3)
    expect(new Set(names).size).toBe(names.length)
    await expect(
      background.keepAlive(async () => {
        throw new Error('save failed')
      }),
    ).rejects.toThrow('save failed')
  })

  it('keepAlive runs the task without Web Locks', async () => {
    const { window, document } = page()
    expect(await webBackground({ window, document }).keepAlive(async () => 'done')).toBe('done')
  })
})
