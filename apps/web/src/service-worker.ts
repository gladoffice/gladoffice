// SPDX-License-Identifier: Apache-2.0
export function registerServiceWorker(
  onUpdate: (apply: () => void) => void,
  onError: (message: string) => void,
): void {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return
  let cacheWarningShown = false
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data?.type === 'OFFLINE_CACHE_UNAVAILABLE' && !cacheWarningShown) {
      cacheWarningShown = true
      onError(
        'Offline caching is unavailable or full. You can keep working online; save important files to your device.',
      )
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
        .catch((error) =>
          onError(
            `Offline caching is unavailable: ${error instanceof Error ? error.message : String(error)}`,
          ),
        )
    },
    { once: true },
  )
}
