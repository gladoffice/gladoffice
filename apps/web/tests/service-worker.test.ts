// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { registerServiceWorker, takeNewestWorker, updateWaiting } from '../src/service-worker'

const worker = (name: string) => ({ name }) as unknown as ServiceWorker

it('offers a newer worker that waits behind the one in control', () => {
  const old = worker('old')
  const next = worker('next')
  expect(updateWaiting({ waiting: next, active: old }, old)).toBe(true)
})

it('never calls a first install an update, even when WebKit reports it controlling while waiting', () => {
  const first = worker('first')
  // Chromium and Firefox: nothing controls the page yet.
  expect(updateWaiting({ waiting: first, active: null }, null)).toBe(false)
  // WebKit, seen in a fresh Playwright context: the installed worker is both waiting and controller.
  expect(updateWaiting({ waiting: first, active: null }, first)).toBe(false)
})

it('offers nothing when no worker waits or the page is not controlled', () => {
  const old = worker('old')
  expect(updateWaiting({ waiting: null, active: old }, old)).toBe(false)
  expect(updateWaiting({ waiting: worker('next'), active: old }, null)).toBe(false)
})

afterEach(() => {
  vi.unstubAllEnvs()
  delete (navigator as { serviceWorker?: unknown }).serviceWorker
  delete (document as { readyState?: unknown }).readyState
})

/** A browser with service workers, where the page has `readyState`. */
function stubBrowser(readyState: DocumentReadyState) {
  vi.stubEnv('PROD', true)
  const register = vi.fn(async () => ({
    waiting: null,
    active: null,
    addEventListener: vi.fn(),
  }))
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { register, addEventListener: vi.fn(), controller: null },
  })
  Object.defineProperty(document, 'readyState', { configurable: true, value: readyState })
  return register
}

it('registers the worker at once when the page finished loading before the call', () => {
  // main.ts awaits the language before registering, so `load` may be long gone
  const register = stubBrowser('complete')
  registerServiceWorker(vi.fn(), vi.fn())
  expect(register).toHaveBeenCalledOnce()
})

it('registers the worker after load while the page is still loading', () => {
  const register = stubBrowser('interactive')
  registerServiceWorker(vi.fn(), vi.fn())
  expect(register).not.toHaveBeenCalled()
  window.dispatchEvent(new Event('load'))
  expect(register).toHaveBeenCalledOnce()
})

it('registers the sites-only worker in the mobile app and none in the desktop app', async () => {
  const register = stubBrowser('complete')
  registerServiceWorker(vi.fn(), vi.fn(), 'desktop')
  expect(register).not.toHaveBeenCalled()
  // the mobile app serves its own files from its package; the worker keeps the sites' files
  registerServiceWorker(vi.fn(), vi.fn(), 'mobile')
  expect(register).toHaveBeenCalledOnce()
  // a string through the Trusted Types policy (docs/spec/architecture.md, Trusted Types)
  const url = new URL(String((register.mock.calls[0] as unknown as [string])[0]))
  expect(url.pathname.endsWith('/sw.js')).toBe(true)
  expect(url.search).toBe('?sites')
  registerServiceWorker(vi.fn(), vi.fn())
  const browser = new URL(String((register.mock.calls[1] as unknown as [string])[0]))
  expect(browser.search).toBe('')
})

it('Reload on an update another window already applied reloads at once', async () => {
  // that window's worker took over this page too: no worker waits, and none will change
  vi.stubEnv('PROD', true)
  const old = worker('old')
  const registration = { waiting: worker('next') as ServiceWorker | null, active: old }
  Object.assign(registration, { addEventListener: vi.fn() })
  const listen = vi.fn()
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { register: async () => registration, addEventListener: listen, controller: old },
  })
  Object.defineProperty(document, 'readyState', { configurable: true, value: 'complete' })
  let apply: (() => void) | undefined
  const reload = vi.fn()
  registerServiceWorker((run) => (apply = run), vi.fn(), undefined, reload)
  await vi.waitFor(() => expect(apply).toBeDefined())
  registration.waiting = null
  apply!()
  expect(reload).toHaveBeenCalledOnce()
  expect(listen).not.toHaveBeenCalledWith('controllerchange', expect.anything())
})

it("an editor frame names the shell's entry script under the web app's worker only", async () => {
  const { editorPageUrl } = await import('../src/editor-page-url')
  const script = document.createElement('script')
  script.type = 'module'
  script.src = new URL('assets/home-AbC123.js', document.baseURI).href
  document.head.append(script)
  try {
    const controlled = (scriptURL: string | null) =>
      Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        value: { controller: scriptURL && { scriptURL } },
      })
    controlled(null)
    expect(new URL(editorPageUrl()).search).toBe('')
    controlled(new URL('sw.js?sites', document.baseURI).href)
    expect(new URL(editorPageUrl()).search).toBe('')
    controlled(new URL('sw.js', document.baseURI).href)
    const url = new URL(editorPageUrl())
    expect(url.pathname.endsWith('/editor.html')).toBe(true)
    expect(url.searchParams.get('shell')).toBe(new URL(script.src).pathname)
  } finally {
    script.remove()
  }
})

/** A worker container whose `update()` finds `next`, a worker still installing. */
function containerWithUpdate(
  next: (EventTarget & { state: string; postMessage: () => void }) | null,
) {
  const container = new EventTarget() as EventTarget & {
    controller: unknown
    getRegistration: () => Promise<unknown>
  }
  container.controller = worker('old')
  const registration = {
    installing: null as unknown,
    waiting: null as unknown,
    update: vi.fn(async () => {
      registration.installing = next
    }),
  }
  container.getRegistration = async () => registration
  return { container: container as unknown as ServiceWorkerContainer, registration }
}

function installingWorker() {
  const next = Object.assign(new EventTarget(), {
    state: 'installing',
    postMessage: vi.fn(),
  })
  return next
}

it('a reload for a new release lets the newest worker take over first', async () => {
  const next = installingWorker()
  const { container, registration } = containerWithUpdate(next)
  next.postMessage.mockImplementation(() => {
    // the worker skips waiting, activates and claims the page
    container.dispatchEvent(new Event('controllerchange'))
  })
  let done = false
  const taken = takeNewestWorker(container).then(() => (done = true))
  await vi.waitFor(() => expect(registration.update).toHaveBeenCalledOnce())
  await new Promise((resolve) => setTimeout(resolve))
  // nothing is applied while the new worker installs
  expect(next.postMessage).not.toHaveBeenCalled()
  next.state = 'installed'
  next.dispatchEvent(new Event('statechange'))
  await taken
  expect(next.postMessage).toHaveBeenCalledWith({ type: 'APPLY_UPDATE' })
  expect(done).toBe(true)
})

it('a reload goes on when no newer worker exists, its install fails or it never takes over', async () => {
  // no worker in control: nothing to replace
  await takeNewestWorker({ controller: null } as ServiceWorkerContainer)
  // the server has the same worker
  await takeNewestWorker(containerWithUpdate(null).container)
  // a failed install
  const failed = installingWorker()
  const failingSetup = containerWithUpdate(failed)
  const failing = takeNewestWorker(failingSetup.container)
  await vi.waitFor(() => expect(failingSetup.registration.update).toHaveBeenCalledOnce())
  await new Promise((resolve) => setTimeout(resolve))
  failed.state = 'redundant'
  failed.dispatchEvent(new Event('statechange'))
  await failing
  expect(failed.postMessage).not.toHaveBeenCalled()
  // a worker that never takes over: the wait ends after the timeout
  const stuck = installingWorker()
  stuck.state = 'installed'
  await takeNewestWorker(containerWithUpdate(stuck).container, 20)
  expect(stuck.postMessage).toHaveBeenCalledOnce()
})
