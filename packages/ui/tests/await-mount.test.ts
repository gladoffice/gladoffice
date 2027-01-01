// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// When an {#await} block mounts its content twice (docs/spec/quality.md, Code: Parts loaded
// with {#await}).
import { mount, settled, unmount } from 'svelte'
import { afterEach, expect, it } from 'vitest'
import AwaitMount, { type Way } from './fixtures/AwaitMount.svelte'

let host: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (host) await unmount(host)
  host = undefined
})

async function mounts(way: Way): Promise<number> {
  let count = 0
  host = mount(AwaitMount, { target: document.body, props: { way, onmounted: () => count++ } })
  await expect.poll(() => count).toBeGreaterThan(0)
  await import('./fixtures/AwaitChild.svelte')
  await settled()
  return count
}

it.each(['import', 'held'] as const)(
  'an await block whose expression reads nothing its content writes mounts it once: %s',
  async (way) => expect(await mounts(way)).toBe(1),
)

// Svelte 5.61: if this fails after an update, Svelte has mended it and the rule can go
it.each(['state', 'derived'] as const)(
  'an await block that reads a store its content writes as it mounts mounts it again: %s',
  async (way) => expect(await mounts(way)).toBe(2),
)
