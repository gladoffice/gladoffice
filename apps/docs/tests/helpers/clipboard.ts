// SPDX-License-Identifier: Apache-2.0
import { vi } from 'vitest'
import type { ClipboardPayload } from '@gladoffice/docs-core/editor/paste-actions'

export function picturesLoad() {
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 100
      naturalHeight = 100
      onload = () => {}
      set src(_value: string) {
        queueMicrotask(() => this.onload())
      }
    },
  )
}

export function mockClipboard(read: () => Promise<ClipboardPayload>) {
  const clipboard = {
    read: async () => {
      const payload = await read()
      const blobs: Record<string, Blob> = {}
      if (payload.html) blobs['text/html'] = new Blob([payload.html])
      if (payload.text) blobs['text/plain'] = new Blob([payload.text])
      if (payload.image) blobs[payload.image.type] = payload.image
      return [{ types: Object.keys(blobs), getType: async (type: string) => blobs[type] }]
    },
  }
  vi.stubGlobal(
    'navigator',
    new Proxy(navigator, {
      get(target, key) {
        return key === 'clipboard' ? clipboard : Reflect.get(target, key, target)
      },
    }),
  )
  vi.stubGlobal(
    'DataTransfer',
    class {
      private values = new Map<string, string>()
      setData(type: string, value: string) {
        this.values.set(type, value)
      }
      getData(type: string) {
        return this.values.get(type) ?? ''
      }
      get types() {
        return [...this.values.keys()]
      }
    },
  )
  vi.stubGlobal(
    'ClipboardEvent',
    class extends Event {
      clipboardData: DataTransfer | null
      constructor(type: string, init: ClipboardEventInit) {
        super(type, init)
        this.clipboardData = init.clipboardData ?? null
      }
    },
  )
}
