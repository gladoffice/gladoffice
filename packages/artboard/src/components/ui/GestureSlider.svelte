<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'

  /** A range input whose whole drag is one undo step. */
  let {
    value,
    min,
    max,
    step = 1,
    onChange,
    class: className = '',
  }: {
    value: number
    min: number
    max: number
    step?: number
    onChange: (v: number) => void
    class?: string
  } = $props()
</script>

<input
  type="range"
  {min}
  {max}
  {step}
  {value}
  onpointerdown={() => editor.beginGesture()}
  onpointerup={() => editor.endGesture()}
  oninput={(e) => onChange(parseFloat(e.currentTarget.value))}
  class="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-ink-200 accent-brand-600 {className}"
/>
