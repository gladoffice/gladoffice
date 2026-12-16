// SPDX-License-Identifier: Apache-2.0
import { trustedScriptUrl } from '@gladoffice/platform/trusted-types'
/**
 * A newer worker waits behind the one in control. A first install is not an update:
 * WebKit can report the newly installed worker as waiting and already controlling the
 * page at once, before any worker has been active.
 */
export function updateWaiting(
  registration: Pick<ServiceWorkerRegistration, 'waiting' | 'active'>,
  controller: ServiceWorker | null,
): boolean {
  const { waiting, active } = registration
  return waiting !== null && active !== null && controller !== null && waiting !== controller
}

/**
 * onCacheError gets the browser's reason, or nothing when the cache is full. `app` is
 * `platform.app`: the desktop app serves every file locally and has no worker; the mobile
 * app serves its own files from its package but loads templates, pictures and fonts from
 * their sites, so its worker keeps only those (`sw.js?sites`, docs/spec/mobile.md).
 */
export function registerServiceWorker(
  onUpdate: (apply: () => void) => void,
  onCacheError: (reason?: string) => void,
  app?: 'desktop' | 'mobile',
  reload = () => location.reload(),
): void {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD || app === 'desktop') return
  let cacheWarningShown = false
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data?.type === 'OFFLINE_CACHE_UNAVAILABLE' && !cacheWarningShown) {
      cacheWarningShown = true
      onCacheError()
    }
  })
  const register = () => {
    void navigator.serviceWorker
      .register(
        trustedScriptUrl(new URL(app === 'mobile' ? 'sw.js?sites' : 'sw.js', document.baseURI)),
        {
          scope: './',
        },
      )
      .then((registration) => {
        // a blocked registration (automation, some privacy modes) resolves to nothing
        if (!registration) return
        const offerUpdate = () => {
          if (!updateWaiting(registration, navigator.serviceWorker.controller)) return
          onUpdate(() => {
            const waiting = registration.waiting
            // another window applied it: its worker controls this page already, and no
            // controller change is coming
            if (!waiting) return reload()
            let refreshed = false
            navigator.serviceWorker.addEventListener('controllerchange', () => {
              if (!refreshed) {
                refreshed = true
                reload()
              }
            })
            waiting.postMessage({ type: 'APPLY_UPDATE' })
          })
        }
        offerUpdate()
        registration.addEventListener('updatefound', () => {
          registration.installing?.addEventListener('statechange', offerUpdate)
        })
      })
      .catch((error) => onCacheError(error instanceof Error ? error.message : String(error)))
  }
  // main.ts registers after awaiting the language, so `load` may already have fired
  if (document.readyState === 'complete') register()
  else window.addEventListener('load', register, { once: true })
}

/**
 * Before a reload for a new release (docs/spec/architecture.md, A release removes the
 * previous release's lazy chunks): fetch the newest worker and let it take over. The
 * worker in control answers page loads with its own release's shell, so without this a
 * reload would bring back the old page. Gives up after `timeout` ms; the reload goes on.
 */
export async function takeNewestWorker(
  container: ServiceWorkerContainer | undefined = globalThis.navigator?.serviceWorker,
  timeout = 10_000,
): Promise<void> {
  if (!container?.controller) return
  let timer: ReturnType<typeof setTimeout> | undefined
  const giveUp = new Promise<void>((resolve) => (timer = setTimeout(resolve, timeout)))
  const takeOver = (async () => {
    const registration = await container.getRegistration()
    if (!registration) return
    await registration.update()
    const worker = registration.installing ?? registration.waiting
    if (!worker || worker === container.controller) return
    const changed = new Promise<void>((resolve) =>
      container.addEventListener('controllerchange', () => resolve(), { once: true }),
    )
    const state = await new Promise<ServiceWorkerState>((resolve) => {
      const settled = () => {
        if (worker.state === 'installing') return
        worker.removeEventListener('statechange', settled)
        resolve(worker.state)
      }
      worker.addEventListener('statechange', settled)
      settled()
    })
    // a worker whose install failed is gone; the one in control stays
    if (state === 'redundant') return
    worker.postMessage({ type: 'APPLY_UPDATE' })
    await changed
  })()
  try {
    await Promise.race([takeOver.catch(() => undefined), giveUp])
  } finally {
    clearTimeout(timer)
  }
}
