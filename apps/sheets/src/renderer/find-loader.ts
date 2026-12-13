// SPDX-License-Identifier: Apache-2.0
// Find and Replace loads on its first use, out of Sheets' first open (editors/spreadsheet.md,
// First open). Every way in (Ctrl+F, Ctrl+H, the ribbon, command search) waits for the load, so a
// request made before it finished still opens Find.
import type { IFindReplaceService } from '@univerjs/find-replace'
import type { FindDeps, FindFeature } from './find-feature'
import type { UniverRuntime } from './univer-state'

const provided = new WeakMap<UniverRuntime, FindDeps>()
const loads = new WeakMap<UniverRuntime, Promise<FindFeature>>()
const loaded = new WeakMap<UniverRuntime, FindFeature>()

/** Lets `openFind` install Find on this runtime; returns the teardown. */
export function provideFind(runtime: UniverRuntime, deps: FindDeps): () => void {
  provided.set(runtime, deps)
  return () => {
    provided.delete(runtime)
    const load = loads.get(runtime)
    loads.delete(runtime)
    void load?.then(
      (feature) => {
        loaded.delete(runtime)
        feature.dispose()
      },
      () => {},
    )
  }
}

function loadFind(runtime: UniverRuntime, deps: FindDeps): Promise<FindFeature> {
  const pending = loads.get(runtime)
  if (pending) return pending
  const load = import('./find-feature')
    .then(({ installFind }) => installFind(runtime, deps))
    .then((feature) => {
      loaded.set(runtime, feature)
      return feature
    })
  loads.set(runtime, load)
  // the chunk is stored for offline use with the editor; a failed load (a release that removed
  // it) also reaches the shell's stale-build reload (stale-build.ts). The next request retries,
  // though a browser may keep a failed import() failed until the page reloads.
  load.catch(() => {
    if (loads.get(runtime) === load) loads.delete(runtime)
  })
  return load
}

export function openFind(
  runtime: UniverRuntime,
  mode: 'find' | 'replace',
  setMessage: (message: string) => void,
): void {
  const deps = provided.get(runtime)
  if (!deps) return
  const report = (error: unknown) => {
    // a sheet closed meanwhile has no status bar to say it in
    if (provided.has(runtime)) setMessage(error instanceof Error ? error.message : String(error))
  }
  loadFind(runtime, deps).then(() => {
    if (!provided.has(runtime)) return
    runtime.univerAPI
      .executeCommand(
        mode === 'find' ? 'ui.operation.open-find-dialog' : 'ui.operation.open-replace-dialog',
      )
      .catch(report)
  }, report)
}

/** Ends the find session; nothing to end before Find has loaded. */
export function closeFind(runtime: UniverRuntime): void {
  loaded.get(runtime)?.close()
}

export function loadedFindService(runtime: UniverRuntime): IFindReplaceService | undefined {
  return loaded.get(runtime)?.service
}
