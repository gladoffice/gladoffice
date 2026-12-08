<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import { parseUnitValue } from '@gladoffice/ui/units'
  import UnitBox from '@gladoffice/ui/svelte/UnitBox.svelte'
  import { clampDocsZoom, type ZoomFitMode } from '../renderer/wheel-zoom'
  import Dialog from './Dialog.svelte'
  let {
    zoom,
    fitValue,
    onApply,
    onClose,
    lang,
  }: {
    zoom: number
    fitValue(mode: ZoomFitMode): number | null
    onApply(target: number | ZoomFitMode): void
    onClose(): void
    lang: Lang
  } = $props()
  const t = (key: Parameters<typeof translate>[1]) => translate(lang, key)
  const presets = [200, 100, 75]
  type Choice = number | ZoomFitMode | 'custom'
  const start = untrack(() => Math.round(zoom))
  let choice = $state<Choice>(presets.includes(start) ? start : 'custom')
  let percent = $state(String(start))
  function pick(value: Choice) {
    choice = value
    if (typeof value === 'number') percent = String(value)
    else if (value !== 'custom') {
      const fitted = fitValue(value)
      if (fitted !== null) percent = String(fitted)
    }
  }
  function commitPercent() {
    const value = parseUnitValue(percent, '%')
    const next = clampDocsZoom(value === null ? start : Math.round(value))
    percent = String(next)
    return next
  }
  function submit() {
    onApply(typeof choice === 'string' && choice !== 'custom' ? choice : commitPercent())
    onClose()
  }
</script>

{#snippet radio(value: Choice, label: string)}
  <label class="zoom-dialog-radio"
    ><input
      type="radio"
      name="zoom-to"
      checked={choice === value}
      onchange={() => pick(value)}
    />{label}</label
  >
{/snippet}
<Dialog {lang} label={t('ribbonZoomDialog')} class="gs-form zoom-dialog" {onClose}>
  <form
    novalidate
    onsubmit={(event) => {
      event.preventDefault()
      submit()
    }}
  >
    <fieldset class="zoom-dialog-group">
      <legend>{t('ribbonZoomTo')}</legend>
      <div class="zoom-dialog-radios">
        {@render radio(200, '200%')}{@render radio('width', t('ribbonPageWidth'))}
        {@render radio(100, '100%')}{@render radio('text', t('ribbonZoomTextWidth'))}
        {@render radio(75, '75%')}{@render radio('page', t('ribbonWholePage'))}
      </div>
    </fieldset>
    <label class="zoom-dialog-percent">
      <span>{t('ribbonZoomPercent')}</span>
      <UnitBox unit="%">
        {#snippet children(unitId)}
          <input
            type="text"
            inputmode="decimal"
            autocomplete="off"
            value={percent}
            aria-describedby={unitId}
            oninput={(event) => {
              percent = event.currentTarget.value
              const number = parseUnitValue(percent, '%')
              choice = number !== null && presets.includes(number) ? number : 'custom'
            }}
            onblur={commitPercent}
            onkeydown={(event) => {
              if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
              event.preventDefault()
              const base = parseUnitValue(percent, '%') ?? start
              const next = clampDocsZoom(Math.round(base) + (event.key === 'ArrowUp' ? 10 : -10))
              percent = String(next)
              choice = presets.includes(next) ? next : 'custom'
            }}
          />
        {/snippet}
      </UnitBox>
    </label>
    <div class="gladoffice-dialog-actions">
      <button type="button" onclick={onClose}>{t('ribbonCancel')}</button>
      <button type="submit" class="gladoffice-dialog-primary">{t('ribbonOk')}</button>
    </div>
  </form>
</Dialog>
