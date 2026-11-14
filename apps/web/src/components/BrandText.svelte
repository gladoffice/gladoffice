<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A string with its {brand} drawn as the brand wordmark (docs/spec/shell.md, Brand wordmark);
     the same markup as WORDMARK_HTML in ../wordmark.ts, styled by packages/ui/src/wordmark.css. -->
<script lang="ts">
  import { BRAND_TOKEN } from '../wordmark'

  let { text }: { text: string } = $props()
  const parts = $derived(text.split(BRAND_TOKEN))
</script>

{#each parts as part, i (i)}{#if i > 0}<span class="gladoffice-wordmark" translate="no"
      ><span class="gladoffice-wordmark-glad">Glad</span>Office</span
    >{/if}{part}{/each}
