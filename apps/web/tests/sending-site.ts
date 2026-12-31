// SPDX-License-Identifier: Apache-2.0
// A website that sends a file, played for the tests of docs/spec/open-api.md: the link /open has
// to its opener, and the few browser parts jsdom lacks.
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer'
import { BroadcastChannel as NodeChannel } from 'node:worker_threads'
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
  const channels: NodeChannel[] = []
  vi.stubGlobal(
    'BroadcastChannel',
    class extends NodeChannel {
      constructor(name: string) {
        super(name)
        channels.push(this)
      }
    },
  )
  // jsdom's own are not what a channel hands over
  vi.stubGlobal('File', NodeFile)
  vi.stubGlobal('Blob', NodeBlob)
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: {
      request: async (name: string) => void held.push({ name }),
      query: async () => ({ held: [...held] }),
    },
  })
  return {
    closePage: () => void (held.length = 0),
    closeChannels: () => channels.forEach((channel) => channel.close()),
  }
}

export const heading = () => document.querySelector('h1')?.textContent
export const button = (label: string) =>
  [...document.querySelectorAll('button')].find((one) => one.textContent === label)
