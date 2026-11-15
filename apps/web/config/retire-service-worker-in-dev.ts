// SPDX-License-Identifier: Apache-2.0
import type { Plugin } from 'vite'

// The dev server shares its origin with `bun run preview`. A production worker
// left there keeps answering navigations from its cache, so the dev page never
// loads. Serve a worker that clears GladOffice caches, unregisters itself and
// reloads its pages; the browser installs it on its next update check.
const retiringServiceWorker = `// SPDX-License-Identifier: Apache-2.0
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil((async () => {
  const names = await caches.keys();
  await Promise.all(names.filter(name => name.startsWith('gladoffice-')).map(name => caches.delete(name)));
  await self.registration.unregister();
  for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate(client.url);
})()));
`

export function retireServiceWorkerInDev(): Plugin {
  return {
    name: 'gladoffice-retire-service-worker-in-dev',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (new URL(request.url ?? '/', 'http://localhost').pathname !== '/sw.js') return next()
        response.setHeader('Content-Type', 'text/javascript; charset=utf-8')
        response.setHeader('Cache-Control', 'no-cache')
        response.end(retiringServiceWorker)
      })
    },
  }
}
