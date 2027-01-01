<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The days from one date to another, counted both ways, and the working days among them. -->
<script lang="ts">
  import { joinList } from '@gladoffice/i18n'
  import { isoDate } from '@gladoffice/i18n/calendar'
  import { daysBetween, spanBetween, workingDays } from '@gladoffice/tools-core/dates'
  import DateField from '@gladoffice/ui/svelte/DateField.svelte'
  import { currentLang } from '../../i18n/runtime.svelte'
  import CopyButton from '../CopyButton.svelte'
  import { kept } from '../kept.svelte'
  import type { Place } from './place.svelte'
  import PlacePicker from './PlacePicker.svelte'
  import { t } from './strings'
  import { dateFieldLabels, spanText, weekendText, weeksText } from './words'

  let { place, chosen }: { place: Place; chosen: () => void } = $props()

  const today = isoDate(new Date())
  // only what was chosen is kept: today is another day tomorrow
  const own = kept<{ from?: string; to?: string }>('between', {})
  const from = $derived(own.from ?? today)
  const to = $derived(own.to ?? `${today.slice(0, 4)}-12-31`)

  const lang = $derived(currentLang())
  const labels = $derived(dateFieldLabels())
  const ends = $derived(from && to ? [from, to].sort() : undefined)
  const days = $derived(ends && daysBetween(ends[0]!, ends[1]!))
  const span = $derived(ends && spanBetween(ends[0]!, ends[1]!))
  const work = $derived(ends && place.calendar && workingDays(ends[0]!, ends[1]!, place.calendar))
</script>

<div class="tool-stack">
  <div class="tool-row">
    {#each ['from', 'to'] as const as end (end)}
      <div class="tool-field date">
        <label for="dates-{end}">{t(end)}</label>
        <DateField
          id="dates-{end}"
          {lang}
          {labels}
          label={t(end)}
          bind:value={() => (end === 'from' ? from : to), (date) => (own[end] = date)}
        />
      </div>
    {/each}
  </div>

  {#if days !== undefined && span}
    <div class="answer" aria-live="polite">
      <div class="line">
        <p class="tool-result" data-result="days">{t('days', { n: days })}</p>
        <CopyButton text={String(days)} label={t('copyResult')} />
      </div>
      <p>{t('bothCounted', { days: t('days', { n: days + 1 }) })}</p>
      {#if days >= 7}<p>{t('sameAs', { time: weeksText(days) })}</p>{/if}
      {#if span.years || span.months}<p>{t('sameAsMonths', { time: spanText(span) })}</p>{/if}
    </div>
  {/if}

  <section class="tool-panel tool-stack" aria-labelledby="dates-working">
    <h2 id="dates-working">{t('workingDays')}</h2>
    <div><PlacePicker {place} {chosen} /></div>
    {#if work === null}
      <p class="tool-note">{t('tooLong')}</p>
    {:else if work && place.calendar && ends}
      <div class="answer" aria-live="polite">
        <div class="line">
          <p class="tool-result" data-result="working">{t('workingCount', { n: work.working })}</p>
          <CopyButton text={String(work.working)} label={t('copyResult')} />
        </div>
        <p>{t('workingBoth')}</p>
        {#if work.weekend || work.holidays.length}
          <p>
            {t('takenOff', {
              list: joinList(
                [
                  ...(work.weekend ? [t('weekendDays', { n: work.weekend })] : []),
                  ...(work.holidays.length ? [t('holidayCount', { n: work.holidays.length })] : []),
                ],
                lang,
              ),
            })}
          </p>
        {/if}
        {#if work.madeUp}<p>{t('madeUp', { n: work.madeUp })}</p>{/if}
        <p>{weekendText(place.calendar.weekend(ends[1]!))}</p>
        {#if work.outside}<p>{t('someUnknown')}</p>{/if}
      </div>
    {/if}
  </section>
</div>

<style>
  .date {
    flex: 0 1 220px;
  }
  .line {
    display: flex;
    align-items: center;
    gap: var(--space-4);
  }
  .answer p:not(.tool-result) {
    margin: var(--space-2) 0 0;
  }
  section .tool-result {
    font-size: 32px;
  }
</style>
