<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The ways an {#await} block names the part it waits for (await-mount.test.ts). The store is
     replaced as a whole on each write, as the editors' stores are. -->
<script lang="ts">
  export type Way = 'import' | 'held' | 'state' | 'derived'

  let { way, onmounted }: { way: Way; onmounted: () => void } = $props()
  let store = $state.raw({ kind: 'child' as const, busy: false })

  const parts = { child: () => import('./AwaitChild.svelte') }
  let held = $state.raw(parts.child())
  const kind = $derived(store.kind)

  function onmount() {
    onmounted()
    if (!store.busy) store = { ...store, busy: true }
  }
</script>

{#if way === 'import' && store.kind}
  {#await import('./AwaitChild.svelte') then { default: Child }}<Child {onmount} />{/await}
{:else if way === 'held'}
  {#await held then { default: Child }}<Child {onmount} />{/await}
{:else if way === 'state'}
  {#await parts[store.kind]() then { default: Child }}<Child {onmount} />{/await}
{:else}
  {#await parts[kind]() then { default: Child }}<Child {onmount} />{/await}
{/if}
