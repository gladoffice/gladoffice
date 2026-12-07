<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- More Colors' colour square and hex field (MoreColors.svelte loads it on first use). -->
<script lang="ts">
  import { format } from '@gladoffice/i18n'
  import { formatColor, parseColor, type Rgba } from '../color'
  import { colorPickerLabels } from '../strings-color-picker'
  import HexField from './HexField.svelte'
  import HsvPicker from './HsvPicker.svelte'

  let {
    color,
    disabled,
    apply,
    onInput,
  }: {
    color: string
    disabled: boolean
    apply: string | undefined
    onInput: (hex: string) => void
  } = $props()

  const labels = colorPickerLabels()
  let held: string | null = $state(null)
  const shown = $derived(held ?? color)

  function input(rgba: Rgba | null): void {
    if (!rgba) return
    const hex = formatColor({ ...rgba, a: 1 })
    if (apply) held = hex
    else onInput(hex)
  }
</script>

<div class="gcp-custom">
  <HsvPicker
    color={shown}
    height={150}
    labels={{
      area: labels.color,
      areaText: (s, v) => format(labels.colorValue, { s, v }),
      hue: labels.hue,
    }}
    onChange={input}
  />
  <HexField
    class="gcp-hex"
    color={shown}
    label={labels.hex}
    onChange={(hex) => input(parseColor(hex))}
  />
  {#if apply}
    <button
      type="button"
      class="gcp-apply"
      disabled={disabled || !held}
      onmousedown={(event) => event.preventDefault()}
      onclick={() => held && onInput(held)}>{apply}</button
    >
  {/if}
</div>
