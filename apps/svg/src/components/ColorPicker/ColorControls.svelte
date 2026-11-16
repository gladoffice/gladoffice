<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { getEditor } from '../../store/editor.svelte'

  import { hsvToRgb, rgbToHsv } from '@gladoffice/ui/color'
  import { clamp, hexColor, parseColor, rgbaString } from './color'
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
  const hsv = $derived(rgbToHsv(rgba.r, rgba.g, rgba.b))
  const pureHue = $derived(rgbaString({ ...hsvToRgb({ h: hsv.h, s: 1, v: 1 }), a: 1 }))
  // Writable: a half-typed hex value stays until the colour itself changes.
  let hexValue = $derived(hexColor(rgba))
  let area = $state<HTMLDivElement>()
  let dragging = false

  function updateArea(event: PointerEvent) {
    const bounds = area?.getBoundingClientRect()
    if (!bounds) return
    const next = {
      h: hsv.h,
      s: clamp((event.clientX - bounds.left) / bounds.width),
      v: clamp(1 - (event.clientY - bounds.top) / bounds.height),
    }
    onChange(rgbaString({ ...hsvToRgb(next), a: 1 }), alpha)
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="color-hsv-area"
  bind:this={area}
  style:background-color={pureHue}
  onpointerdown={(event) => {
    beginEdit()
    dragging = true
    event.currentTarget.setPointerCapture(event.pointerId)
    updateArea(event)
  }}
  onpointermove={(event) => {
    if (dragging) updateArea(event)
  }}
  onpointerup={(event) => {
    dragging = false
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId)
  }}
>
  <span class="color-hsv-thumb" style:left="{hsv.s * 100}%" style:top="{(1 - hsv.v) * 100}%"></span>
</div>
<label class="color-slider-row">
  <span>{t('color.hue')}</span>
  <input
    class="hue-slider"
    type="range"
    min="0"
    max="359"
    value={Math.round(hsv.h)}
    onpointerdown={beginEdit}
    oninput={(event) =>
      onChange(
        rgbaString({ ...hsvToRgb({ ...hsv, h: Number(event.currentTarget.value) }), a: 1 }),
        alpha,
      )}
  />
</label>
<label class="color-slider-row">
  <span>{t('color.alpha')}</span>
  <input
    class="alpha-slider"
    style:--svg-alpha-color={rgbaString({ ...rgba, a: 1 })}
    type="range"
    min="0"
    max="1"
    step="0.01"
    value={alpha}
    onpointerdown={beginEdit}
    oninput={(event) => onChange(rgbaString({ ...rgba, a: 1 }), Number(event.currentTarget.value))}
  />
</label>
<label class="color-hex-row">
  <span>{t('color.hex')}</span>
  <input
    value={hexValue}
    maxlength={7}
    spellcheck={false}
    onfocus={beginEdit}
    oninput={(event) => {
      hexValue = event.currentTarget.value
      if (/^#[\da-f]{6}$/i.test(hexValue)) onChange(hexValue.toLowerCase(), alpha)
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
