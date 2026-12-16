// SPDX-License-Identifier: Apache-2.0
// A fake Electron preload (`gladofficeDesktop`, apps/desktop/electron/preload.ts) for the
// desktop tests: `answer` plays the main process, `emit` sends an app event.

type Listener = (payload: unknown) => void

export type Answer = (
  command: string,
  args: Record<string, unknown> | undefined,
  body?: Uint8Array,
) => unknown

export interface FakeElectron {
  /** replace it to change what the main process answers */
  answer: Answer
  invoke(command: string, args?: Record<string, unknown>, body?: Uint8Array): Promise<unknown>
  on(event: string, listener: Listener): () => void
  computePort(request: string): Promise<void>
  pathOf(file: File): string
  /** the path a dropped File carries; a File missing here has none, as one the page built */
  paths: Map<File, string>
  /** the paths pathOf granted (the preload's `gladoffice:dropped`) */
  granted: string[]
  emit(event: string, payload: unknown): void
  /** how many listeners an event has */
  listening(event: string): number
}

export function fakeElectron(answer: Answer, target: object = globalThis): FakeElectron {
  const listeners = new Map<string, Set<Listener>>()
  const fake: FakeElectron = {
    answer,
    async invoke(command, args, body) {
      return fake.answer(command, args, body)
    },
    on(event, listener) {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event)!.add(listener)
      return () => void listeners.get(event)!.delete(listener)
    },
    async computePort() {},
    paths: new Map(),
    granted: [],
    pathOf(file) {
      const path = fake.paths.get(file) ?? ''
      if (path) fake.granted.push(path)
      return path
    },
    emit: (event, payload) => listeners.get(event)?.forEach((listener) => listener(payload)),
    listening: (event) => listeners.get(event)?.size ?? 0,
  }
  ;(target as Record<string, unknown>).gladofficeDesktop = fake
  return fake
}

export function removeFakeElectron(target: object = globalThis): void {
  delete (target as Record<string, unknown>).gladofficeDesktop
}
