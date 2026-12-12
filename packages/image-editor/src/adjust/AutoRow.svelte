<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- An adjustment dialog's Auto button and eyedroppers, from its definition's `auto` and
     `picks` (docs/spec/image-editor.md, Auto adjustments). An eyedropper, pressed, takes the
     next click on the canvas and samples that pixel of what the dialog reads. -->
<script lang="ts">
  import { onDestroy } from 'svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { lateText, type LateKey } from '../late/strings.svelte'
  import type { ToolContext } from '../tools/context'
  import { Pipette } from '../vendor/lucide/icons'
  import type { AdjustmentDef, Values } from './registry'

  let {
    ctx,
    def,
    values = $bindable(),
  }: { ctx: ToolContext; def: AdjustmentDef; values: Values } = $props()

  let armed = $state<string | null>(null)
  const say = (key: LateKey) => lateText(ctx.lang ?? 'en', key)
  // the layer, or under an adjustment layer the picture below it: the layers from the
  // adjustment up are hidden for the read, so neither its own preview nor what lies over it counts;
  // its groups stay (a group sits above its layers, and hiding it would hide them all)
  function source() {
    const { doc } = ctx
    if (doc.layer.pixels.width) return doc.layer.pixels
    const groups = new Set<number>()
    for (let id = doc.layer.parent; id !== undefined && !groups.has(id);) {
      groups.add(id)
      id = doc.layers.find((l) => l.id === id)?.parent
    }
    const shown = doc.layers.slice(doc.active).filter((l) => l.visible && !groups.has(l.id))
    for (const l of shown) l.visible = false
    try {
      return ctx.snapshot()
    } finally {
      for (const l of shown) l.visible = true
    }
  }

  function auto() {
    values = def.auto!($state.snapshot(values), source(), ctx.doc.selection)
  }

  function arm(pick: NonNullable<AdjustmentDef['picks']>[number]) {
    const on = armed !== pick.id
    armed = on ? pick.id : null
    ctx.pickPoint?.(
      on
        ? (x, y) => {
            armed = null
            const p = source()
            const [px, py] = [Math.floor(x), Math.floor(y)]
            if (px < 0 || py < 0 || px >= p.width || py >= p.height) return
            const i = (py * p.width + px) * 4
            // a transparent pixel holds no colour (its stored RGB is usually black)
            if (!p.data[i + 3]) return
            values = pick.set($state.snapshot(values), [p.data[i]!, p.data[i + 1]!, p.data[i + 2]!])
          }
        : null,
    )
  }

  onDestroy(() => {
    if (armed) ctx.pickPoint?.(null)
  })
</script>

<span class="pe-auto-row">
  {#if def.auto}
    <button type="button" onclick={auto} data-pe-auto>{say('autoButton')}</button>
  {/if}
  {#each def.picks ?? [] as pick (pick.id)}
    <button
      type="button"
      class="pe-auto-pick"
      title={say(pick.label)}
      aria-label={say(pick.label)}
      aria-pressed={armed === pick.id}
      onclick={() => arm(pick)}
      data-pe-pick={pick.id}><Icon icon={Pipette} size={16} /></button
    >
  {/each}
</span>

<style>
  .pe-auto-row {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .pe-auto-pick {
    display: inline-flex;
    padding: 2px;
    cursor: pointer;
  }
  /* pressed in the kind colour, as the view tools */
  .pe-auto-pick[aria-pressed='true'] {
    color: var(--accent);
    background: var(--bg-selected);
  }
  /* each dropper's point, Photoshop's black, grey and white droppers */
  .pe-auto-pick[data-pe-pick='black'] :global(svg) {
    fill: var(--color-text-primary);
  }
  .pe-auto-pick[data-pe-pick='grey'] :global(svg) {
    fill: var(--border-strong);
  }
  .pe-auto-pick[data-pe-pick='white'] :global(svg) {
    fill: var(--surface);
  }
</style>
