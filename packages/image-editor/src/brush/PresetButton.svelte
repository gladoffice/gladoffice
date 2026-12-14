<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The options bar's Preset button (docs/spec/image-editor.md, Brush options UI › The options
     bar): the preset's stroke thumbnail and name, a dot when modified; a press opens the
     preset picker. Only the button is in the first open: the name, the thumbnail and the
     picker load with the long-actions chunk. -->
<script lang="ts">
  import type { EditorState } from '../editor/state.svelte'
  import type { BrushTool } from './fields'

  let { ed }: { ed: EditorState } = $props()
  const uid = $props.id()

  let choice = $state<typeof import('./choice')>()
  // the long-actions chunk waits for an idle moment after the first open (Budgets), or a press
  const load = () => import('./choice').then((module) => (choice = module))
  $effect(() => {
    if (typeof requestIdleCallback !== 'function') return void load()
    const idle = requestIdleCallback(() => void load(), { timeout: 2000 })
    return () => cancelIdleCallback(idle)
  })
  const tool = $derived(ed.tool as BrushTool)
  const name = $derived(choice?.presetName(ed.code, ed.brushPresets[tool]) ?? '')
  const modified = $derived(choice?.isModified(ed) ?? false)

  let button = $state<HTMLButtonElement>()
  let thumb = $state<HTMLCanvasElement>()
  // drawn by the engine on the next frame after a change, as the panel's preview
  $effect(() => {
    const values = $state.snapshot(ed.brush)
    const paper = ed.paper
    const eraser = ed.tool === 'eraser'
    const canvas = thumb
    if (!canvas || !choice) return
    let stop = false
    const frame = requestAnimationFrame(async () => {
      const preview = await import('./preview')
      const maps = await preview.mapsFor(values, paper)
      if (!stop) preview.drawPreview(canvas, values, [0, 0, 0], eraser, maps)
    })
    return () => {
      stop = true
      cancelAnimationFrame(frame)
    }
  })
</script>

<button
  bind:this={button}
  type="button"
  class="pe-preset-button"
  title={name}
  aria-label={modified && choice ? choice.modifiedName(ed.code, name) : name}
  aria-haspopup="listbox"
  aria-expanded={ed.presetPickerOpen}
  aria-controls={ed.presetPickerOpen ? `${uid}-picker` : undefined}
  onclick={() => {
    void load()
    ed.presetPickerOpen = !ed.presetPickerOpen
  }}
  data-command="image.brushPreset"
  data-pe-brush-preset
  ><canvas width="48" height="20" bind:this={thumb}></canvas><span class="pe-preset-name"
    >{name}</span
  >{#if modified}<span class="pe-preset-dot" aria-hidden="true">•</span>{/if}</button
>
{#if ed.presetPickerOpen && button}
  {#await import('./PresetPicker.svelte') then picker}<picker.default
      {ed}
      id="{uid}-picker"
      anchor={button}
      onclose={(focusBack: boolean) => {
        ed.presetPickerOpen = false
        if (focusBack) button?.focus()
      }}
    />{/await}
{/if}

<style>
  .pe-preset-button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0 6px 0 2px;
    cursor: pointer;
    color: inherit;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
  }
  .pe-preset-button:hover {
    background: var(--bg-hover);
  }
  .pe-preset-button[aria-expanded='true'] {
    background: var(--bg-selected);
  }
  .pe-preset-button canvas {
    display: block;
    width: 48px;
    height: 20px;
  }
  /* the name is cut with an ellipsis after 16 characters */
  .pe-preset-name {
    max-width: 16ch;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  @media (max-width: 639px) {
    .pe-preset-name {
      display: none;
    }
  }
  @media (pointer: coarse) {
    .pe-preset-button {
      height: 44px;
    }
  }
</style>
