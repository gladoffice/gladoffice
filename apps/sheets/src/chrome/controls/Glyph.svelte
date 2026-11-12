<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A ribbon glyph: the drawn icon for its symbol, or the symbol as text (letterforms
     such as $, ?, θ and ƒx are typography, not icons). -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { GLYPHS } from '../icons'

  let { symbol }: { symbol: string } = $props()
</script>

<span class="tool-symbol" aria-hidden="true"
  >{#if GLYPHS[symbol]}{@html trustedHtml(GLYPHS[symbol])}{:else}{symbol}{/if}</span
>
