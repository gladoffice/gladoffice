// SPDX-License-Identifier: Apache-2.0
// Music and SVG import the zoom group after their first open: a test file that ends before
// that import lands would see it fail after the environment's teardown (an unhandled error
// that fails the run). Waiting for the same module at the end lets it land first.
import { afterAll } from 'vitest'

afterAll(async () => {
  await import('../src/svelte/ZoomGroup.svelte')
})
