<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  let { children }: { children: Snippet } = $props();
</script>

<div class="ribbon-stack">{@render children()}</div>

<style>
  .ribbon-stack {
    display: flex;
    flex-direction: column;
    justify-content: flex-start;
    gap: 0.125rem;
    padding-top: 0.125rem;
  }
</style>
