<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'

  /** A range input whose whole drag, or each keyboard step, is one undo step. */
  let {
    value,
    min,
    max,
    step = 1,
    onChange,
    label,
    class: className = '',
    command,
  }: {
    value: number
    min: number
    max: number
    step?: number
    onChange: (v: number) => void
    /** the slider's accessible name */
    label?: string
    class?: string
    /** the coverage id, as `data-command` (docs/testing/coverage.md) */
    command?: string
  } = $props()
</script>

<input
  type="range"
  {min}
  {max}
  {step}
  {value}
  aria-label={label}
  data-command={command}
  onpointerdown={() => editor.beginGesture()}
  onpointerup={() => editor.endGesture()}
  oninput={(e) => {
    // a keyboard or assistive-technology step has no pointer: it is its own gesture,
    // which `change` ends, so the step is undoable (a drag's gesture is already open)
    editor.beginGesture()
    onChange(parseFloat(e.currentTarget.value))
  }}
  onchange={() => editor.endGesture()}
  class="gesture-slider {className}"
/>

<style>
  .gesture-slider {
    height: 0.375rem;
    width: 100%;
    cursor: pointer;
    appearance: none;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-ink-200);
    accent-color: var(--color-brand-600);
  }
</style>
