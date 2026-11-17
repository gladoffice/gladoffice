<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Excel's Goal Seek: three fields, then an asynchronous solve whose guesses are
     journaled edits (undo restores everything). The dialog stays open to show
     the outcome; a run takes seconds, so it offers no cancel meanwhile. -->
<script lang="ts">
  import { formatNumber, parseNumber } from '../../renderer/i18n/numbers'
  import { getChrome } from '../context'
  import Dialog from './Dialog.svelte'

  const CELL_REF = /^[A-Za-z]{1,3}\d{1,7}$/
  const chrome = getChrome()
  const t = $derived(chrome.t)
  let setCell = $state(chrome.actions.activeCell())
  let toValue = $state('')
  let byCell = $state('')
  let busy = $state(false)
  let outcome: string | null = $state(null)
  let error: string | null = $state(null)
  const valid = $derived(
    CELL_REF.test(setCell.trim()) && CELL_REF.test(byCell.trim()) && toValue.trim() !== '',
  )
  const close = (): void => {
    if (!busy) chrome.closeDialog()
  }

  async function solve(): Promise<void> {
    const target = parseNumber(toValue, chrome.lang)
    if (!Number.isFinite(target)) {
      error = t('dlgGoalSeekNeedNumber')
      return
    }
    busy = true
    error = null
    outcome = null
    try {
      const result = await chrome.actions.goalSeek(setCell.trim(), target, byCell.trim())
      // A failed run can end on a guess whose formula errored (NaN reached).
      const round = (value: number): string =>
        Number.isFinite(value)
          ? formatNumber(value, chrome.lang, { maximumFractionDigits: 6, useGrouping: false })
          : '—'
      outcome = t(result.found ? 'dlgGoalSeekFound' : 'dlgGoalSeekNotFound', {
        value: round(result.solution),
        reached: round(result.reached),
      })
    } catch (failure) {
      error = failure instanceof Error ? failure.message : String(failure)
    } finally {
      busy = false
    }
  }
</script>

<Dialog label={t('dlgGoalSeekTitle')} onClose={close} title={t('dlgGoalSeekTitle')}>
  <section class="dialog-body">
    <div class="dialog-grid">
      <label>
        {t('dlgGoalSeekSetCell')}
        <input data-autofocus bind:value={setCell} placeholder="B5" disabled={busy} />
      </label>
      <label>
        {t('dlgGoalSeekToValue')}
        <input bind:value={toValue} placeholder="0" disabled={busy} />
      </label>
      <label>
        {t('dlgGoalSeekByCell')}
        <input bind:value={byCell} placeholder="B2" disabled={busy} />
      </label>
    </div>
    <p class="dialog-note">{t('dlgGoalSeekNote')}</p>
    {#if outcome}<p class="dialog-note">{outcome}</p>{/if}
    {#if error}<p class="dialog-note dialog-error" role="alert">{error}</p>{/if}
  </section>
  <div class="gladoffice-dialog-actions">
    <button disabled={busy} onclick={chrome.closeDialog}>{t('dlgClose')}</button>
    <button
      class="gladoffice-dialog-primary"
      disabled={!valid || busy}
      onclick={() => void solve()}
    >
      {busy ? t('dlgGoalSeekSolving') : t('dlgGoalSeekSolve')}
    </button>
  </div>
</Dialog>
