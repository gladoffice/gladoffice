// SPDX-License-Identifier: Apache-2.0
import type { Plugin } from 'vite'

const STUB = '\0gladoffice-worker-svelte-stub'

/**
 * A worker never draws a component, but a pixel map it runs can share a module with one: the
 * image editor's adjustments (`src/adjust/*.adjustment.ts`) name their dialog as a lazy
 * import, and a look in the filter worker runs those adjustments (docs/spec/image-editor.md,
 * Looks). The worker builds have no Svelte compiler, so such an import resolves to an empty
 * module there instead of failing the build.
 */
export function workersWithoutSvelte(): Plugin {
  return {
    name: 'gladoffice-workers-without-svelte',
    enforce: 'pre',
    resolveId: (id) => (id.split('?')[0]!.endsWith('.svelte') ? STUB : null),
    load: (id) => (id === STUB ? 'export default null' : null),
  }
}
