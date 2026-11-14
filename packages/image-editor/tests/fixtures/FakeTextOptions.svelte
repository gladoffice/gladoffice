<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { ExtraOptionsProps } from '../../src/tools/context'
  let { text }: ExtraOptionsProps = $props()
</script>

<button
  type="button"
  data-fake-text-options
  onclick={() => {
    text.extra.vertical = true
    text.css = 'writing-mode: vertical-rl'
  }}>V</button
>
