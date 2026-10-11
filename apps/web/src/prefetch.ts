// SPDX-License-Identifier: Apache-2.0
import type { EditorKind } from '@gladoffice/platform'

interface PrefetchManifest {
  editors: Partial<Record<EditorKind, string[]>>
}
let manifest: Promise<PrefetchManifest> | undefined
const scheduled = new Set<string>()
let painted = false
let compiler: Worker | undefined
let compiling = 0

/** Compile one engine in a worker that answers once per job and is closed when idle. */
function compileWasm(href: string): void {
  if (!compiler) {
    const worker = new Worker(new URL('./wasm-prefetch-worker.ts', import.meta.url), {
      type: 'module',
      name: 'gladoffice-wasm-prefetch',
    })
    const close = () => {
      worker.terminate()
      if (compiler === worker) [compiler, compiling] = [undefined, 0]
    }
    worker.onmessage = () => {
      if (--compiling === 0) close()
    }
    // a worker that failed to start or crashed answers nothing more
    worker.onerror = close
    compiler = worker
  }
  compiling++
  compiler.postMessage(href)
}
const queued = new Set<EditorKind>()

function scheduleIdle(callback: () => void, timeout = 6000): void {
  if ('requestIdleCallback' in window) window.requestIdleCallback(callback, { timeout })
  else globalThis.setTimeout(callback, 1500)
}

function hasReducedData(): boolean {
  const connection = (
    navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
  ).connection
  return (
    connection?.saveData === true || ['slow-2g', '2g'].includes(connection?.effectiveType ?? '')
  )
}

function getManifest(): Promise<PrefetchManifest> {
  manifest ??= fetch(new URL('editor-preload.json', document.baseURI), {
    priority: 'low',
  } as RequestInit).then((response) => {
    if (!response.ok) throw new Error('No production prefetch manifest')
    return response.json()
  })
  return manifest
}

export async function prefetchEditor(kind: EditorKind, intent = false): Promise<void> {
  if (!painted) {
    queued.add(kind)
    return
  }
  if (!intent && hasReducedData()) return
  try {
    const assets = (await getManifest()).editors[kind] ?? []
    for (const asset of assets) {
      if (scheduled.has(asset)) continue
      scheduled.add(asset)
      const url = new URL(asset, document.baseURI)
      if (url.origin !== location.origin) continue
      // The compiler lives in a worker; no module evaluation or WASM compilation
      // happens on the home page's main thread.
      if (asset.endsWith('.wasm')) {
        compileWasm(url.href)
      } else if (!document.createElement('link').relList.supports('prefetch')) {
        // Safari has no rel=prefetch. A plain same-origin fetch still passes
        // through the service worker, which caches the build asset for offline use.
        void fetch(url, { priority: intent ? 'auto' : 'low' } as RequestInit).catch(() => {})
      } else {
        const link = document.createElement('link')
        link.rel = 'prefetch'
        link.href = url.href
        link.crossOrigin = 'anonymous'
        link.setAttribute('fetchpriority', intent ? 'auto' : 'low')
        document.head.append(link)
      }
    }
  } catch {
    /* Speculative loading is optional; opening an editor reports errors. */
  }
}

export function startIdlePrefetch(): void {
  // Two frames put the first paint ahead of every speculative fetch, including
  // manifest and WASM requests. The shell does not import editor code eagerly.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      painted = true
      queued.forEach((kind) => void prefetchEditor(kind, true))
      queued.clear()
      const kinds: EditorKind[] = ['docs', 'sheets', 'slides', 'pdf', 'code']
      let cursor = 0
      const next = () => {
        if (cursor >= kinds.length || hasReducedData()) return
        void prefetchEditor(kinds[cursor++]).then(() => scheduleIdle(next))
      }
      scheduleIdle(next)
    }),
  )
}
