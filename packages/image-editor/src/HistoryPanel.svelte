<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The History panel under Layers (docs/spec/image-editor.md, History panel): the opening
     state and every undo step by name, the current one marked, the undone ones dimmed; a
     click undoes or redoes up to that state. While an operation is pending the rows wait
     (disabled) until it is applied or cancelled (Pending operations). -->
<script lang="ts">
  import { tick } from 'svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import type { PictureDoc } from './doc'
  import type { ToolContext } from './tools/context'
  import { toolIcon } from './tools/registry'

  let { ctx }: { ctx: ToolContext } = $props()

  /** Reach the clicked history position within a single document command. */
  function jump(doc: PictureDoc, revision: number): void {
    if (!doc.mayWrite()) return
    const history = doc.history
    const target =
      revision === history.baseRevision
        ? 0
        : history.steps.findIndex((step) => history.revisionOf(step) === revision) + 1
    if (!target && revision !== history.baseRevision) return
    while (doc.history.position > target) doc.undo()
    while (doc.history.position < target) doc.redo()
  }

  const rows = $derived.by(() => {
    void ctx.version
    const { steps, position } = ctx.doc.history
    return {
      base: ctx.doc.history.baseRevision,
      steps: steps.map((s) => ({
        step: ctx.doc.history.revisionOf(s),
        label: (s.prefix ? `${s.prefix}: ` : '') + ctx.t(s.label),
        icon: toolIcon(s.label),
      })),
      position,
    }
  })
  let list = $state<HTMLElement>()
  $effect(() => {
    void rows
    void tick().then(() =>
      list?.querySelector('[aria-current]')?.scrollIntoView?.({ block: 'nearest' }),
    )
  })
</script>

<div class="pe-history" bind:this={list}>
  {#each [{ label: ctx.t('stepOpen'), icon: undefined, step: rows.base }, ...rows.steps] as { label, icon, step }, i (i)}
    <button
      type="button"
      class:pe-undone={i > rows.position}
      aria-current={i === rows.position ? 'step' : undefined}
      disabled={ctx.pending}
      onclick={() => {
        const clicked = step
        void ctx.enqueue(() => jump(ctx.doc, clicked))
      }}
      data-pe-history-step={i}
      ><span class="pe-history-icon" aria-hidden="true"
        >{#if icon}<Icon {icon} size={14} />{/if}</span
      >{label}</button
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
  /* the tool's icon before its step's name, as Photoshop's History panel; an empty cell keeps the names in line */
  .pe-history-icon {
    display: inline-flex;
    flex: none;
    width: 14px;
    margin-inline-end: 6px;
  }
  .pe-history button[aria-current] {
    background: var(--bg-selected);
    font-weight: 600;
  }
  .pe-undone {
    opacity: var(--disabled-opacity, 0.5);
  }
</style>
