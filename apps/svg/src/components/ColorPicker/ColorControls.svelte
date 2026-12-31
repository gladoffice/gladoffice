<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { getEditor } from '../../store/editor.svelte'

  import HexField from '@gladoffice/ui/svelte/HexField.svelte'
  import HsvPicker from '@gladoffice/ui/svelte/HsvPicker.svelte'
  import { hexColor, parseColor } from './color'
  import '../../i18n/en-late'
  const editor = getEditor()
  const { t } = editor

  let {
    color,
    alpha,
    onChange,
    beginEdit,
  }: {
    color: string
    alpha: number
    onChange(color: string, alpha: number): void
    beginEdit(): void
  } = $props()

  const SWATCHES = [
    '#4f8cff',
    '#7c5cff',
    '#f25585',
    '#ff9f43',
    '#ffd166',
    '#45c486',
    '#24b8c7',
    '#f2f4f8',
    '#697386',
    '#171a21',
  ]

  const rgba = $derived(parseColor(color))
  // the picker's colour with the exact alpha, so a hue or square change keeps it
  const pickerColor = $derived(`rgba(${rgba.r},${rgba.g},${rgba.b},${alpha})`)
</script>

<HsvPicker
  color={pickerColor}
  height={176}
  onStart={beginEdit}
  labels={{
    area: t('color.field'),
    areaText: (s, v) => t('color.fieldValue', { s, v }),
    hue: t('color.hue'),
    alpha: t('color.alpha'),
  }}
  onChange={(next) => onChange(hexColor(next), next.a)}
/>
<label class="color-hex-row">
  <span>{t('color.hex')}</span>
  <HexField
    {color}
    label={t('color.hex')}
    onStart={beginEdit}
    onChange={(hex) => {
      const typed = parseColor(hex)
      // #rgba and #rrggbbaa carry an alpha of their own
      onChange(hexColor(typed), hex.length === 5 || hex.length === 9 ? typed.a : alpha)
    }}
  />
  <output>{Math.round(alpha * 100)}%</output>
</label>
<div class="color-swatches" aria-label={t('color.swatches')}>
  {#each SWATCHES as swatch (swatch)}
    <button
      type="button"
      aria-label={t('color.setColor', { color: swatch })}
      style:background={swatch}
      onclick={() => {
        beginEdit()
        onChange(swatch, alpha)
      }}
    ></button>
  {/each}
</div>
