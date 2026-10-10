<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onDestroy } from 'svelte';

  let {
    owner,
    lang,
    onInspect,
    onDispose,
  }: {
    owner: object;
    lang: string;
    onInspect(owner: object): void;
    onDispose(): void;
  } = $props();
  let count = $state(0);
  $effect(() => {
    const inspect = () => onInspect(owner);
    window.addEventListener('pdf-feature-probe', inspect);
    return () => window.removeEventListener('pdf-feature-probe', inspect);
  });
  onDestroy(() => onDispose());
</script>

<button
  onclick={() => {
    count++;
    onInspect(owner);
  }}>{lang}:{count}</button
>
