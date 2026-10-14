<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A non-modal panel fetched on first use (editors.md, Sheets chrome, First open).
     Nothing shows until it arrives; offline before the chunk was cached, it never does. -->
<script lang="ts" generics="Props extends Record<string, unknown>">
  import type { Component } from 'svelte'

  let { load, props }: { load: () => Promise<{ default: Component<Props> }>; props: Props } =
    $props()

  const body = $derived(
    load().catch((error: unknown) => {
      console.error(error)
      return new Promise<never>(() => {})
    }),
  )
</script>

{#await body then { default: Body }}
  <Body {...props} />
{/await}
