<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A part of the editor loaded when it is first shown (docs/spec/editors/design.md, First
     open): nothing renders until `when` holds and the part has loaded; from then on it stays
     mounted, as when it was imported statically, so a dialog keeps its choices between
     openings. A failed load is an error toast, and `onfail` takes back what asked for the
     part; the next showing tries again. -->
<script lang="ts">
  import type { Component } from 'svelte'
  import type { LazyPart } from '@gladoffice/ui/svelte/lazy-part'
  import { errorToast } from './overlays.svelte'

  let {
    part,
    when = true,
    onfail,
    ...props
  }: {
    // `any`: each part has its own props
    part: LazyPart<Component<any>>
    when?: boolean
    onfail?: () => void
    [prop: string]: unknown
  } = $props()

  const report = (error: unknown) => {
    errorToast(error instanceof Error ? error.message : String(error), error)
    onfail?.()
  }
  const Part = $derived(when || part.component ? part.need(report) : undefined)
</script>

{#if Part}<Part {...props} />{/if}
