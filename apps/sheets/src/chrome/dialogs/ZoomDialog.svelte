<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { clampZoomPercent, SHEET_ZOOM_MAX, SHEET_ZOOM_MIN } from '../../renderer/zoom-range'
  import { getChrome } from '../context'
  import Dialog from './Dialog.svelte'

  const PRESETS = [200, 100, 75, 50, 25] as const
  type Choice = (typeof PRESETS)[number] | 'fit' | 'custom'

  const chrome = getChrome()
  const t = $derived(chrome.t)
  const zoom = chrome.snapshot.zoomPercent
  let choice: Choice = $state(PRESETS.find((value) => value === zoom) ?? 'custom')
  let custom = $state(String(zoom))
  let error = $state(false)

  function apply(): void {
    if (choice === 'fit') chrome.run('zoom-to-selection')
    else if (choice === 'custom') {
      const value = Number(custom.trim().replace(/%$/, ''))
      if (!Number.isFinite(value) || value !== clampZoomPercent(value)) {
        error = true
        return
      }
      chrome.run(`zoom:${value}`)
    } else chrome.run(`zoom:${choice}`)
    chrome.closeDialog()
  }
</script>

<Dialog
  label={t('dlgZoomTitle')}
  className="zoom-dialog"
  onClose={chrome.closeDialog}
  onkeydown={(event) => {
    // A focused button (Cancel) keeps its own Enter activation.
    if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
      event.preventDefault()
      apply()
    }
  }}
>
  <header>{t('dlgZoomTitle')}</header>
  <section class="dialog-body">
    <fieldset class="zoom-choices">
      <legend>{t('dlgZoomMagnification')}</legend>
      {#each PRESETS as value (value)}
        <label class="dialog-check">
          <input
            type="radio"
            name="zoom-choice"
            data-command="dialog.zoom.{value}"
            data-autofocus={choice === value ? '' : undefined}
            checked={choice === value}
            onchange={() => (choice = value)}
          />
          {value}%
        </label>
      {/each}
      <label class="dialog-check">
        <input
          type="radio"
          name="zoom-choice"
          data-command="dialog.zoom.fit"
          checked={choice === 'fit'}
          onchange={() => (choice = 'fit')}
        />
        {t('dlgZoomFitSelection')}
      </label>
      <label class="dialog-check zoom-custom">
        <input
          type="radio"
          name="zoom-choice"
          data-command="dialog.zoom.custom"
          checked={choice === 'custom'}
          onchange={() => (choice = 'custom')}
        />
        {t('dlgZoomCustom')}
        <input
          type="number"
          min={SHEET_ZOOM_MIN}
          max={SHEET_ZOOM_MAX}
          data-command="dialog.zoom.percent"
          data-autofocus={choice === 'custom' ? '' : undefined}
          value={custom}
          onfocus={() => (choice = 'custom')}
          oninput={(event) => {
            custom = event.currentTarget.value
            error = false
          }}
        />
        %
      </label>
    </fieldset>
    {#if error}
      <p class="dialog-note dialog-error" role="alert">
        {t('dlgZoomRangeError', { min: SHEET_ZOOM_MIN, max: SHEET_ZOOM_MAX })}
      </p>
    {/if}
  </section>
  <div class="dialog-actions">
    <button class="secondary" data-command="dialog.zoom.cancel" onclick={chrome.closeDialog}
      >{t('dlgCancel')}</button
    >
    <button class="primary-action" data-command="dialog.zoom.ok" onclick={apply}
      >{t('dlgOk')}</button
    >
  </div>
</Dialog>
