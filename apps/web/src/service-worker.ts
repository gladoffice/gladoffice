// SPDX-License-Identifier: Apache-2.0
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
      .register(new URL(app === 'mobile' ? 'sw.js?sites' : 'sw.js', document.baseURI), {
        scope: './',
      })
      .then((registration) => {
        const offerUpdate = () => {
          if (!updateWaiting(registration, navigator.serviceWorker.controller)) return
          onUpdate(() => {
            let refreshed = false
            navigator.serviceWorker.addEventListener('controllerchange', () => {
              if (!refreshed) {
                refreshed = true
                location.reload()
              }
            })
            registration.waiting?.postMessage({ type: 'APPLY_UPDATE' })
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
