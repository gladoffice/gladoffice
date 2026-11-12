// SPDX-License-Identifier: Apache-2.0
import './lazy-parts'
import { afterEach, expect, vi } from 'vitest'
import { flushSync, mount, unmount, type Component } from 'svelte'
import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import type { DocumentController } from '../../src/renderer/document-controller.svelte'
import { testHost } from './docs-host'

const cleanups = new Set<() => Promise<void>>()
afterEach(async () => {
  for (const cleanup of [...cleanups].reverse()) await cleanup()
})

export function act<T>(callback: () => T): T {
  const value = callback()
  if (value instanceof Promise) return value.finally(() => flushSync()) as T
  flushSync()
  return value
}

/** Mount the production Svelte component; prop updates retain its DOM and local drafts. */
export function render<P extends object>(component: Component<P>, initial: NoInfer<P>) {
  const container = document.body.appendChild(document.createElement('div'))
  const props = createComponentProps(initial)
  let instance = flushSync(() => mount(component, { target: container, props }))
  let disposal: Promise<void> | undefined
  const dispose = () => {
    disposal ??= unmount(instance).then(() => {
      container.remove()
      cleanups.delete(dispose)
    })
    return disposal
  }
  cleanups.add(dispose)
  return {
    container,
    props,
    rerender(next: Partial<P>) {
      flushSync(() => Object.assign(props, next))
    },
    remount() {
      void unmount(instance)
      instance = flushSync(() => mount(component, { target: container, props }))
    },
    unmount: dispose,
  }
}

export function nativeRootEnvironment() {
  setModuleLang('en')
  localStorage.clear()
  vi.stubGlobal('CSS', { escape: (value: string) => value })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  })
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign(new EventTarget(), {
      status: 'loaded',
      ready: Promise.resolve(),
      check: () => true,
    }),
  })
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] })
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => new DOMRect(),
  })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
}

/**
 * Transform and load the whole Docs root once, outside any test's own timeout:
 * a cold import of its module graph alone can take most of 20 s on a busy machine.
 */
export async function preloadNativeRoot(): Promise<void> {
  await import('../../src/web-svelte/Docs.svelte')
}
/** Use with `beforeAll(preloadNativeRoot, NATIVE_ROOT_PRELOAD_MS)`. */
export const NATIVE_ROOT_PRELOAD_MS = 180_000

export async function nativeRoot() {
  const { default: Docs } = await import('../../src/web-svelte/Docs.svelte')
  let controller!: DocumentController
  const view = render(Docs, {
    host: testHost(),
    lang: 'en',
    onReady: (value: DocumentController) => {
      controller = value
    },
  })
  await vi.waitFor(() => expect(controller.sections.length, controller.status).toBeGreaterThan(0))
  flushSync()
  return { ...view, controller }
}
