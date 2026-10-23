<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  let { label, children }: { label: string; children: Snippet } = $props();
</script>

<div class="flex h-full shrink-0 flex-col border-r border-slate-200 px-1.5 last:border-r-0">
  <div class="flex flex-1 items-start gap-0.5 pt-1">{@render children()}</div>
  <div class="pb-0.5 text-center text-[11px] leading-none text-slate-500">{label}</div>
</div>
