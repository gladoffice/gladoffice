// SPDX-License-Identifier: Apache-2.0
// A website that sends a file, played for the tests of docs/spec/open-api.md: the link /open has
// to its opener, and the few browser parts jsdom lacks.
import { vi } from 'vitest'

export const SITE = 'https://files.example.com'

export interface Heard {
  message: { type: string; id?: string; name?: string; file?: Blob }
  target: string
}

export function sendingSite() {
  const heard: Heard[] = []
  const opener = {
    closed: false,
    postMessage: (message: Heard['message'], target: string) =>
      void heard.push({ message, target }),
  }
  /** a message to /open, as the browser marks it */
  const say = (data: unknown, { origin = SITE, source = opener as unknown } = {}) => {
    const event = new MessageEvent('message', { data, origin })
    Object.defineProperty(event, 'source', { value: source })
    window.dispatchEvent(event)
  }
  return { heard, opener, say }
}

/** the browser around /open and the app; the lock of a page is held until `closePage` */
export function browserParts() {
  const held: { name: string }[] = []
  // a file arrives with its name, as in a browser; Node 22's own channel makes it a nameless Blob
  const channels = new Set<Channel>()
  class Channel {
    onmessage?: (event: { data: unknown }) => void
    constructor(readonly name: string) {
      channels.add(this)
    }
    postMessage(data: unknown) {
      for (const other of channels)
        if (other !== this && other.name === this.name)
          queueMicrotask(() => channels.has(other) && other.onmessage?.({ data }))
    }
    close() {
      channels.delete(this)
    }
  }
  vi.stubGlobal('BroadcastChannel', Channel)
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: {
      request: async (name: string) => void held.push({ name }),
      query: async () => ({ held: [...held] }),
    },
  })
  return {
    closePage: () => void (held.length = 0),
    closeChannels: () => channels.clear(),
  }
}

export const heading = () => document.querySelector('h1')?.textContent
export const button = (label: string) =>
  [...document.querySelectorAll('button')].find((one) => one.textContent === label)
