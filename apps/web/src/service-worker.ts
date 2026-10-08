// SPDX-License-Identifier: Apache-2.0
/** onCacheError gets the browser's reason, or nothing when the cache is full. */
export function registerServiceWorker(
  onUpdate: (apply: () => void) => void,
  onCacheError: (reason?: string) => void,
): void {
  // The desktop app serves its files locally; offline caching has nothing to add.
  const desktop = '__TAURI_INTERNALS__' in globalThis
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD || desktop) return
  let cacheWarningShown = false
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data?.type === 'OFFLINE_CACHE_UNAVAILABLE' && !cacheWarningShown) {
      cacheWarningShown = true
      onCacheError()
    }
  })
  window.addEventListener(
    'load',
    () => {
      void navigator.serviceWorker
        .register(new URL('sw.js', document.baseURI), { scope: './' })
        .then((registration) => {
          const offerUpdate = () => {
            if (!registration.waiting || !navigator.serviceWorker.controller) return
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
    },
    { once: true },
  )
}
