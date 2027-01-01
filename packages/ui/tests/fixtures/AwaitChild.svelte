<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A part loaded on use that writes to its parent's store as it mounts (await-mount.test.ts). -->
<script lang="ts">
  import { onMount } from 'svelte'

  let { onmount }: { onmount: () => void } = $props()
  onMount(() => onmount())
</script>

<p data-part></p>
