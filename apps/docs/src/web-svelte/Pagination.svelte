<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { mountPagination, type PaginationContext } from '../renderer/pagination-controller'

  let { context }: { context: PaginationContext } = $props()

  $effect(() => {
    const current = context
    return untrack(() => mountPagination(current))
  })
</script>
