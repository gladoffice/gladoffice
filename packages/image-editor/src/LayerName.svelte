<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { isComposing } from '@gladoffice/ui/composing'

  /**
   * A layer's name in the Layers lists (docs/spec/image-editor.md, Layer model › Rename): a
   * button that chooses the layer; a double-click turns it into a text field, and Enter or
   * leaving the field renames the layer (an empty or unchanged name changes nothing), Escape
   * keeps the old name.
   */
  let {
    name,
    pressed,
    onclick,
    onrename,
  }: {
    /** the name as shown (the bottom layer's default name translated) */
    name: string
    pressed: boolean
    onclick: (e: MouseEvent) => void
    onrename: (name: string) => void
  } = $props()

  let editing = $state(false)
  let field = $state<HTMLInputElement>()

  function start(e: MouseEvent) {
    e.stopPropagation()
    editing = true
  }
  function finish(keep: boolean) {
    if (!editing) return
    const raw = field!.value
    const value = raw.trim()
    editing = false
    if (keep && raw !== name && value && value !== name) onrename(value)
  }
  $effect(() => {
    if (!field) return
    field.focus()
    field.select()
  })
</script>

{#if editing}
  <input
    bind:this={field}
    class="pe-layer-name pe-layer-rename"
    value={name}
    maxlength="255"
    aria-label={name}
    onkeydown={(e) => {
      e.stopPropagation()
      if (isComposing(e)) return
      if (e.key === 'Enter') finish(true)
      else if (e.key === 'Escape') finish(false)
    }}
    onblur={() => finish(true)}
    data-pe-layer-rename
  />
{:else}
  <button type="button" class="pe-layer-name" aria-pressed={pressed} {onclick} ondblclick={start}
    >{name}</button
  >
{/if}

<style>
  .pe-layer-rename {
    flex: 1;
    min-width: 0;
    height: 28px;
    font: inherit;
  }
</style>
