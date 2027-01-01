<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A date some time later or earlier: by the calendar, and by working days. -->
<script lang="ts">
  import { isoDate, isoParts } from '@gladoffice/i18n/calendar'
  import { addWorkingDays, shiftDate } from '@gladoffice/tools-core/dates'
  import DateField from '@gladoffice/ui/svelte/DateField.svelte'
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte'
  import { currentLang } from '../../i18n/runtime.svelte'
  import CopyButton from '../CopyButton.svelte'
  import { kept } from '../kept.svelte'
  import type { Place } from './place.svelte'
  import PlacePicker from './PlacePicker.svelte'
  import { t } from './strings'
  import { dateFieldLabels, dateText, weekendText } from './words'

  let { place, chosen }: { place: Place; chosen: () => void } = $props()

  const units = [
    ['years', 'fieldYears'],
    ['months', 'fieldMonths'],
    ['weeks', 'fieldWeeks'],
    ['days', 'fieldDays'],
  ] as const

  const today = isoDate(new Date())
  interface Own {
    /** only once it was chosen: today is another day tomorrow */
    start?: string
    sign: 1 | -1
    working: number
  }
  const own = kept<Own>('shift', { sign: 1, working: 10 })
  const time = kept('shift time', { years: 0, months: 0, weeks: 0, days: 30 })

  const lang = $derived(currentLang())
  const start = $derived(own.start ?? today)
  const sign = $derived(own.sign)
  const working = $derived(own.working)
  const result = $derived(
    start &&
      shiftDate(start, {
        years: sign * time.years,
        months: sign * time.months,
        weeks: sign * time.weeks,
        days: sign * time.days,
      }),
  )
  /** the month that years and months lead to is too short for the day */
  const shortened = $derived.by(() => {
    const month = start && shiftDate(start, { months: sign * (time.years * 12 + time.months) })
    return !!month && isoParts(month)!.day !== isoParts(start)!.day
  })
  const workday = $derived(
    start && place.calendar && addWorkingDays(start, sign * working, place.calendar),
  )
</script>

<div class="tool-stack">
  <div class="tool-row">
    <div class="tool-field date">
      <label for="dates-start">{t('start')}</label>
      <DateField
        id="dates-start"
        {lang}
        labels={dateFieldLabels()}
        label={t('start')}
        bind:value={() => start, (date) => (own.start = date)}
      />
    </div>
    <div class="signs" role="group" aria-label={t('direction')}>
      {#each [[1, 'add'], [-1, 'takeAway']] as const as [value, key] (key)}
        <button
          type="button"
          class="tool-button"
          aria-pressed={sign === value}
          onclick={() => (own.sign = value)}>{t(key)}</button
        >
      {/each}
    </div>
  </div>
  <div class="tool-row">
    {#each units as [unit, key] (unit)}
      <div class="tool-field amount">
        <span class="label" aria-hidden="true">{t(key)}</span>
        <UnitField
          value={time[unit]}
          unit=""
          min={0}
          max={99_999}
          decimals={0}
          label={t(key)}
          oninput={(value) => (time[unit] = Math.round(value))}
          onCommit={(value) => (time[unit] = Math.round(value ?? 0))}
        />
      </div>
    {/each}
  </div>

  {#if start}
    <div class="answer" aria-live="polite">
      {#if result}
        <div class="line">
          <p class="tool-result" data-result="date">{dateText(result)}</p>
          <CopyButton text={dateText(result)} label={t('copyResult')} />
        </div>
        {#if shortened}<p>{t('monthEnd', { day: isoParts(start)!.day })}</p>{/if}
      {:else}
        <p class="tool-note">{t('outOfCalendar')}</p>
      {/if}
    </div>
  {/if}

  <section class="tool-panel tool-stack" aria-labelledby="dates-working">
    <h2 id="dates-working">{t('workingDays')}</h2>
    <div><PlacePicker {place} {chosen} /></div>
    <div class="tool-row">
      <div class="tool-field amount">
        <span class="label" aria-hidden="true">{t('workingDays')}</span>
        <UnitField
          value={working}
          unit=""
          min={0}
          max={99_999}
          decimals={0}
          label={t('workingDays')}
          oninput={(value) => (own.working = Math.round(value))}
          onCommit={(value) => (own.working = Math.round(value ?? 0))}
        />
      </div>
    </div>
    {#if workday === null}
      <p class="tool-note">{t('tooFar')}</p>
    {:else if workday && place.calendar}
      <div class="answer" aria-live="polite">
        <div class="line">
          <p class="tool-result" data-result="workday">{dateText(workday.date)}</p>
          <CopyButton text={dateText(workday.date)} label={t('copyResult')} />
        </div>
        <p>{t('workingNote')}</p>
        <p>{weekendText(place.calendar.weekend(workday.date))}</p>
        {#if workday.outside}<p>{t('someUnknown')}</p>{/if}
      </div>
    {/if}
  </section>
</div>

<style>
  .date {
    flex: 0 1 220px;
  }
  .amount {
    flex: 0 1 120px;
  }
  .amount :global(input) {
    width: 100%;
    font: inherit;
  }
  .signs {
    display: flex;
  }
  .signs .tool-button:first-child {
    border-start-end-radius: 0;
    border-end-end-radius: 0;
  }
  .signs .tool-button:last-child {
    border-inline-start: 0;
    border-start-start-radius: 0;
    border-end-start-radius: 0;
  }
  .signs [aria-pressed='true'] {
    background: var(--bg-selected);
  }
  .line {
    display: flex;
    align-items: center;
    gap: var(--space-4);
  }
  .tool-result {
    font-size: clamp(26px, 5vw, 40px);
  }
  section .tool-result {
    font-size: 28px;
  }
  .answer p:not(.tool-result) {
    margin: var(--space-2) 0 0;
  }
  @media (max-width: 600px) {
    .amount {
      flex: 1 1 40%;
    }
  }
</style>
