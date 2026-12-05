<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * The brush size of the options bar (docs/spec/image-editor.md, Look › Brush size): a
   * slider field (1–300 px) whose arrow opens the slider; an empty or half-typed field
   * changes nothing.
   */
  import SliderField from '../editor/SliderFieldLazy.svelte'

  let { brush, label }: { brush: { size: number }; label: string } = $props()
</script>

<SliderField
  {label}
  min={1}
  max={300}
  unit="px"
  bind:value={brush.size}
  fieldClass="pe-number"
  fieldAttrs={{ 'data-pe-size': '', 'data-pe-size-field': '' }}
  sliderAttrs={{ 'data-pe-size-slider': '' }}
/>
