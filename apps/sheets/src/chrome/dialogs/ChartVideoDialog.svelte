<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Insert > Chart video: the selection as an animated chart film, a new video document
     (docs/spec/data-film.md). -->
<script lang="ts">
  import {
    FILM_KINDS,
    FILM_SECONDS,
    filmKind,
    filmPlan,
    type FilmKind,
    type FilmNotice,
    type FilmProblem,
  } from '@gladoffice/artboard/video/data-film-plan'
  import type { FilmPeriods } from '@gladoffice/sheets-core/film-table'
  import Dropdown from '@gladoffice/ui/svelte/Dropdown.svelte'
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte'
  import { filmFile, gridTable, type FilmGrid } from '../../renderer/chart-film-file'
  import { linkHost } from '../../renderer/link-host'
  import { getChrome } from '../context'
  import type { SheetsKey } from '../i18n'
  import Dialog from './Dialog.svelte'

  let { grid }: { grid: FilmGrid } = $props()

  const KIND: Record<FilmKind, SheetsKey> = {
    race: 'dlgFilmRace',
    columns: 'dlgFilmColumns',
    line: 'dlgFilmLine',
    ring: 'dlgFilmRing',
  }
  const PROBLEM: Record<FilmProblem, SheetsKey> = {
    'no-names': 'dlgFilmNoNames',
    'no-periods': 'dlgFilmNoPeriods',
    negative: 'dlgFilmNegative',
    empty: 'dlgFilmEmpty',
  }
  const NOTICE: Record<FilmNotice['code'], SheetsKey> = {
    periods: 'dlgFilmPeriods',
    names: 'dlgFilmNames',
    gaps: 'dlgFilmGaps',
    rest: 'dlgFilmRest',
    last: 'dlgFilmLast',
  }
  const chrome = getChrome()
  const t = $derived(chrome.t)
  // svelte-ignore state_referenced_locally (the dialog is made anew for each selection)
  const first = gridTable(grid)!

  let periods: FilmPeriods = $state(first.along)
  const table = $derived(gridTable(grid, periods) ?? first)
  let kind: FilmKind = $state(filmKind(first))
  let title = $state(first.title ?? '')
  let portrait = $state(false)
  const plan = $derived(filmPlan(table, { kind, portrait }))
  /** null: as long as the film needs */
  let asked: number | null = $state(null)
  const seconds = $derived(asked ?? plan.seconds)
  let busy = $state(false)
  let error = $state('')

  async function create(): Promise<void> {
    if (busy || plan.problem) return
    busy = true
    error = ''
    try {
      const file = await filmFile(table, {
        kind,
        portrait,
        seconds,
        title: title.trim() || t('appChartVideo'),
        rest: t('dlgFnCatOther'),
      })
      linkHost.openNew?.(file)
      chrome.closeDialog()
    } catch (reason) {
      error = reason instanceof Error ? reason.message : String(reason)
    } finally {
      busy = false
    }
  }
</script>

<Dialog
  label={t('appChartVideo')}
  title={t('appChartVideo')}
  className="chart-video-dialog"
  onClose={chrome.closeDialog}
>
  <form
    class="dialog-grid"
    onsubmit={(event) => {
      event.preventDefault()
      void create()
    }}
  >
    <label class="dialog-span">
      {t('dlgDocInfoTitle')}
      <input name="title" bind:value={title} maxlength="200" />
    </label>
    <label>
      {t('dlgFilmKind')}
      <Dropdown
        ariaLabel={t('dlgFilmKind')}
        value={kind}
        options={FILM_KINDS.map((value) => ({ value, label: t(KIND[value]) }))}
        onPick={(value) => (kind = value)}
      />
    </label>
    <label>
      {t('dlgFilmPeriodsAlong')}
      <Dropdown
        ariaLabel={t('dlgFilmPeriodsAlong')}
        value={periods}
        options={[
          { value: 'columns', label: t('dlgFilmAcross') },
          { value: 'rows', label: t('dlgFilmDown') },
        ]}
        onPick={(value) => (periods = value)}
      />
    </label>
    <label>
      {t('dlgFilmShape')}
      <Dropdown
        ariaLabel={t('dlgFilmShape')}
        value={portrait ? 'portrait' : 'landscape'}
        options={[
          { value: 'landscape', label: `${t('appLandscape')} (16:9)` },
          { value: 'portrait', label: `${t('appPortrait')} (9:16)` },
        ]}
        onPick={(value) => (portrait = value === 'portrait')}
      />
    </label>
    <label>
      {t('dlgFilmLength')}
      <UnitField
        label={t('dlgFilmLength')}
        value={seconds}
        unit="s"
        min={FILM_SECONDS[0]}
        max={FILM_SECONDS[1]}
        decimals={0}
        onCommit={(value) => (asked = value)}
      />
    </label>
    <div class="dialog-span" aria-live="polite">
      {#if plan.problem}
        <p class="dialog-note" data-problem={plan.problem}>{t(PROBLEM[plan.problem])}</p>
      {:else}
        {#each plan.notices as { code, n, of, period } (code)}
          <p class="dialog-note" data-notice={code}>
            {t(NOTICE[code], { n, total: of ?? 0, period: period ?? '' })}
          </p>
        {/each}
      {/if}
    </div>
    <!-- Enter in the title makes the film -->
    <button type="submit" hidden disabled={busy || !!plan.problem}>{t('dlgCreate')}</button>
  </form>
  {#if error}<p class="dialog-note" role="alert">{error}</p>{/if}
  <div class="gladoffice-dialog-actions">
    <button onclick={chrome.closeDialog}>{t('dlgCancel')}</button>
    <button
      class="gladoffice-dialog-primary"
      disabled={busy || !!plan.problem}
      onclick={() => void create()}>{t('dlgCreate')}</button
    >
  </div>
</Dialog>
