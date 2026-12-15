<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The options bar's Preset button (docs/spec/image-editor.md, Brush options UI › The options
     bar): the preset's stroke thumbnail and name, a dot when modified; a press opens the
     preset picker. It loads with the long-actions chunk, at an idle moment after the first
     open (OptionsBar.svelte). -->
<script lang="ts">
  import type { EditorState } from '../editor/state.svelte'
  import { isModified, modifiedName, presetName } from './choice'
  import type { BrushTool } from './fields'

  let { ed }: { ed: EditorState } = $props()
  const uid = $props.id()

  const tool = $derived(ed.tool as BrushTool)
  const name = $derived(presetName(ed.code, ed.brushPresets[tool]))
  const modified = $derived(isModified(ed))

  let button = $state<HTMLButtonElement>()
  let thumb = $state<HTMLCanvasElement>()
  // drawn by the engine on the next frame after a change, as the panel's preview
  $effect(() => {
    const values = $state.snapshot(ed.brush)
    const paper = ed.paper
    const eraser = ed.tool === 'eraser'
    const canvas = thumb
    if (!canvas) return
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
  aria-label={modified ? modifiedName(ed.code, name) : name}
  aria-haspopup="listbox"
  aria-expanded={ed.presetPickerOpen}
  aria-controls={ed.presetPickerOpen ? `${uid}-picker` : undefined}
  onclick={() => {
    ed.presetPickerAt = null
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
      at={ed.presetPickerAt}
      onclose={(focusBack: boolean) => {
        ed.presetPickerOpen = false
        // opened by a right-click on the canvas: the focus goes back there
        if (focusBack) (ed.presetPickerAt ? ed.canvas : button)?.focus()
        ed.presetPickerAt = null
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
