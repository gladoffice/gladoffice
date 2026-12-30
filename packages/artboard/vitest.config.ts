// SPDX-License-Identifier: Apache-2.0
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { svelteTesting } from '@testing-library/svelte/vite'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [svelte(), svelteTesting()],
  // Svelte's browser runtime: component tests mount (jsdom), the server build cannot
  resolve: { conditions: ['browser'] },
  // a test's first import of a big module (charts, icons, the style picker) is transformed
  // inside the test; on a loaded machine that alone passes the 5 s default
  test: {
    // the capabilities the dev harness registers (docs/spec/architecture.md, Artboard
    // capabilities); a test's vi.mock of one of those packages still applies
    setupFiles: [
      './tests/name-worker.ts',
      '../ui/tests/setup-popover.ts',
      '../ui/tests/patient-waits.ts',
      './dev/src/capabilities.ts',
      './dev/src/toasts.ts',
    ],
    testTimeout: 30_000,
    // the icon chunks import Phosphor's SVG files with ?raw. The Svelte plugin lists the
    // dependencies of a Svelte package that depends on this one (@gladoffice/svg) as external,
    // and Node cannot import an external .svg, so Vite has to load them
    server: { deps: { inline: [/@phosphor-icons\/core\/assets\//] } },
  },
})
