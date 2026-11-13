<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The History panel under Layers (docs/spec/picture-editor.md, History panel): the opening
     state and every undo step by name, the current one marked, the undone ones dimmed; a
     click undoes or redoes up to that state. While an operation is pending the rows wait
     (disabled) until it is applied or cancelled (Pending operations). -->
<script lang="ts">
  import { tick } from 'svelte'
  import { jump } from './history'
  import type { ToolContext } from './tools/context'

  let { ctx }: { ctx: ToolContext } = $props()

  const rows = $derived.by(() => {
    void ctx.version
    const { steps, position } = ctx.doc.history
    return { labels: steps.map((s) => (s.prefix ? `${s.prefix}: ` : '') + ctx.t(s.label)), position }
  })
  let list = $state<HTMLElement>()
  $effect(() => {
    void rows
    void tick().then(() => list?.querySelector('[aria-current]')?.scrollIntoView?.({ block: 'nearest' }))
  })
</script>

<div class="pe-history" bind:this={list}>
  {#each [ctx.t('stepOpen'), ...rows.labels] as label, i (i)}
    <button
      type="button"
      class:pe-undone={i > rows.position}
      aria-current={i === rows.position ? 'step' : undefined}
      disabled={ctx.pending}
      onclick={() => jump(ctx.doc.history, i, ctx.undo, ctx.redo)}
      data-pe-history-step={i}>{label}</button
    >
  {/each}
</div>

<style>
  .pe-history {
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 200px;
    overflow: auto;
  }
  /* the attribute outweighs the editor's centred button rule, so the names start at the left */
  .pe-history button[data-pe-history-step] {
    justify-content: flex-start;
    flex: none;
    cursor: pointer;
  }
  .pe-history button[aria-current] {
    background: var(--bg-selected, var(--bg-hover));
    font-weight: 600;
  }
  .pe-undone {
    opacity: var(--disabled-opacity, 0.5);
  }
</style>
