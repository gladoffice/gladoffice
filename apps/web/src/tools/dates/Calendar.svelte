<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A month with its public holidays in the days, or a year of small months; their list beside. -->
<script lang="ts">
  import {
    addDays,
    firstWeekday,
    formatDate,
    gridDays,
    isoDate,
    isoParts,
    isoWeekday,
    monthTitle,
    weekdayNames,
  } from '@gladoffice/i18n/calendar'
  import { regionLocale } from '@gladoffice/platform/region'
  import { weekNumber } from '@gladoffice/tools-core/dates'
  import { holidayName, type Holiday } from '@gladoffice/tools-core/holidays'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { ChevronLeft, ChevronRight } from 'lucide'
  import { currentLang } from '../../i18n/runtime.svelte'
  import type { Place } from './place.svelte'
  import PlacePicker from './PlacePicker.svelte'
  import { t } from './strings'
  import { rangeText, weekdayInitial } from './words'

  let { place, chosen }: { place: Place; chosen: () => void } = $props()

  const today = isoDate(new Date())
  const now = isoParts(today)!
  let year = $state(now.year)
  /** 0 January … 11 December */
  let month = $state(now.month - 1)
  let view = $state<'month' | 'year'>('month')

  const lang = $derived(currentLang())
  // the reader's own region says where a week begins, not the country whose holidays are shown
  const first = firstWeekday(regionLocale())
  const number = $derived(new Intl.NumberFormat(lang, { useGrouping: false }))
  const weekdays = $derived(weekdayNames(lang, first))
  /** for the small months, which have no room for Arabic's or Thai's short names */
  const initials = $derived(gridDays(year, 0, first).slice(0, 7).map(weekdayInitial))
  const title = $derived(view === 'month' ? monthTitle(lang, year, month) : number.format(year))

  const calendar = $derived(place.calendar)
  const holidays = $derived(calendar?.holidays(year) ?? [])
  const worked = $derived(calendar?.worked(year) ?? [])
  const byDay = $derived(
    holidays.reduce(
      (days, holiday) => days.set(holiday.date, [...(days.get(holiday.date) ?? []), holiday]),
      new Map<string, Holiday[]>(),
    ),
  )
  const outside = $derived(!!calendar && (year < calendar.years[0] || year > calendar.years[1]))

  const prefix = (at: number) =>
    `${String(year).padStart(4, '0')}-${String(at + 1).padStart(2, '0')}`
  const sameItems = (a: Holiday[], b: Holiday[]) => {
    const said = (items: Holiday[]) => JSON.stringify(items.map((item) => ({ ...item, date: '' })))
    return said(a) === said(b)
  }
  /** the holidays and worked weekend days of what is shown, in their order; the days of one
      holiday are one entry */
  const listed = $derived(
    [
      ...[...byDay].map(([date, items]) => ({ date, last: date, items })),
      ...worked.map((date) => ({ date, last: date, items: [] as Holiday[] })),
    ]
      .filter(({ date }) => view === 'year' || date.startsWith(prefix(month)))
      .sort((a, b) => a.date.localeCompare(b.date, 'en'))
      .reduce<{ date: string; last: string; items: Holiday[] }[]>((runs, next) => {
        const run = runs.at(-1)
        if (run && addDays(run.last, 1) === next.date && sameItems(run.items, next.items))
          run.last = next.date
        else runs.push(next)
        return runs
      }, []),
  )

  function go(step: number) {
    const at = view === 'year' ? (year + step) * 12 + month : year * 12 + month + step
    const next = Math.floor(at / 12)
    if (next < 1 || next > 9998) return
    year = next
    month = at % 12
  }
  function home() {
    year = now.year
    month = now.month - 1
  }

  const nameOf = (holiday: Holiday) => holidayName(holiday.names, lang, calendar!.lang)
  const isOff = (date: string) =>
    !worked.includes(date) &&
    (byDay.has(date) || !!calendar?.weekend(date).includes(isoWeekday(date)))
  const weeksOf = (at: number) => {
    const days = gridDays(year, at, first)
    return Array.from({ length: days.length / 7 }, (_, week) => days.slice(week * 7, week * 7 + 7))
  }
</script>

{#snippet grid(at: number, small: boolean)}
  <table class={small ? 'small' : 'large'}>
    <caption class="visually-hidden">{monthTitle(lang, year, at)}</caption>
    <thead>
      <tr>
        <th scope="col" class="week"
          ><span aria-hidden="true">{small ? '' : t('weekShort')}</span><span
            class="visually-hidden">{t('week')}</span
          ></th
        >
        {#each weekdays as name, index (name)}
          <th scope="col" aria-label={small ? name : undefined}>{small ? initials[index] : name}</th
          >
        {/each}
      </tr>
    </thead>
    <tbody>
      {#each weeksOf(at) as week (week[0])}
        <tr>
          <th scope="row" class="week">{number.format(weekNumber(week[0]!, first))}</th>
          {#each week as date (date)}
            {@const here = date.startsWith(prefix(at))}
            {@const items = here ? byDay.get(date) : undefined}
            {#if here}
              <td
                data-date={date}
                class:off={isOff(date)}
                class:holiday={!!items}
                class:worked={worked.includes(date)}
                aria-current={date === today ? 'date' : undefined}
              >
                <span class="day">{number.format(Number(date.slice(8)))}</span>
                {#if small}
                  {#if items || worked.includes(date)}
                    <span class="visually-hidden"
                      >{items ? nameOf(items[0]!).name : t('worked')}</span
                    >
                  {/if}
                {:else if items}
                  {#each items as holiday (holiday)}
                    {@const name = nameOf(holiday)}
                    <span class="name" lang={name.lang} title={name.name}>{name.name}</span>
                  {/each}
                {:else if worked.includes(date)}
                  <span class="name">{t('worked')}</span>
                {/if}
              </td>
            {:else}<td class="other"></td>{/if}
          {/each}
        </tr>
      {/each}
    </tbody>
  </table>
{/snippet}

<div class="tool-stack">
  <div><PlacePicker {place} {chosen} /></div>

  <div class="bar">
    <div class="turn">
      <button
        type="button"
        class="tool-button quiet icon"
        aria-label={t(view === 'month' ? 'previousMonth' : 'previousYear')}
        onclick={() => go(-1)}><Icon icon={ChevronLeft} size={20} mirrors /></button
      >
      <h2 aria-live="polite">{title}</h2>
      <button
        type="button"
        class="tool-button quiet icon"
        aria-label={t(view === 'month' ? 'nextMonth' : 'nextYear')}
        onclick={() => go(1)}><Icon icon={ChevronRight} size={20} mirrors /></button
      >
    </div>
    <button type="button" class="tool-button" onclick={home}>{t('today')}</button>
    <div class="views" role="group" aria-label={t('view')}>
      {#each ['month', 'year'] as const as name (name)}
        <button
          type="button"
          class="tool-button"
          aria-pressed={view === name}
          onclick={() => (view = name)}>{t(name)}</button
        >
      {/each}
    </div>
  </div>

  <div class={['page', view]}>
    {#if view === 'month'}
      {@render grid(month, false)}
    {:else}
      <div class="months">
        {#each { length: 12 } as _, at (at)}
          <div>
            <button
              type="button"
              class="open"
              onclick={() => {
                month = at
                view = 'month'
              }}>{monthTitle(lang, year, at)}</button
            >
            {@render grid(at, true)}
          </div>
        {/each}
      </div>
    {/if}

    {#if calendar && place.file}
      <section aria-labelledby="dates-holidays">
        <h3 id="dates-holidays">{t('holidays')}</h3>
        {#if listed.length}
          <ul>
            {#each listed as { date, last, items } (date)}
              <li>
                <span class="when">{rangeText(date, last)}</span>
                <div>
                  {#each items as holiday (holiday)}
                    {@const name = nameOf(holiday)}
                    {@const notes = [
                      holiday.substitute && t('substitute'),
                      holiday.bridge && t('bridge'),
                      holiday.approximate && t('approximate'),
                    ].filter((note) => note !== false)}
                    <p>
                      <span lang={name.lang}>{name.name}</span>
                      {#if name.beside}
                        <small lang={name.beside.lang}>{name.beside.name}</small>
                      {/if}
                      {#each notes as note (note)}<small>{note}</small>{/each}
                    </p>
                  {:else}
                    <p>{t('workedFor')}</p>
                  {/each}
                </div>
              </li>
            {/each}
          </ul>
        {:else if !outside}
          <p class="tool-note">{t('noHolidays')}</p>
        {/if}
        <div class="notes">
          {#if outside}
            <p class="tool-note">
              {t('outsideYears', {
                from: number.format(calendar.years[0]),
                to: number.format(calendar.years[1]),
              })}
            </p>
          {:else}
            {#if year < calendar.complete[0] || year > calendar.complete[1]}
              <p class="tool-note">{t('incomplete', { year: number.format(year) })}</p>
            {/if}
            {#if listed.some(({ items }) => items.some(({ approximate }) => approximate))}
              <p class="tool-note">{t('approximateNote')}</p>
            {/if}
            {#if place.file.regional}
              <p class="tool-note">{t('otherStates')}</p>
            {:else if place.file.parts && !place.state}
              <p class="tool-note">{t('choosePart')}</p>
            {/if}
            {#if place.file.announced}
              <p class="tool-note">
                {t('announced', { year: number.format(place.file.announced) })}
              </p>
            {/if}
            <p class="tool-note">
              {t('known', {
                from: number.format(calendar.years[0]),
                to: number.format(calendar.years[1]),
                date: formatDate(place.file.asOf, lang),
              })}
            </p>
          {/if}
        </div>
      </section>
    {/if}
  </div>
</div>

<style>
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4);
  }
  .turn {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-inline: -10px auto;
  }
  .turn h2 {
    min-width: 8.5em;
    font-size: 22px;
    text-align: center;
  }
  .views {
    display: flex;
  }
  .views .tool-button {
    border-radius: 0;
  }
  .views .tool-button:first-child {
    border-start-start-radius: var(--radius-8);
    border-end-start-radius: var(--radius-8);
  }
  .views .tool-button:last-child {
    border-inline-start: 0;
    border-start-end-radius: var(--radius-8);
    border-end-end-radius: var(--radius-8);
  }
  .views [aria-pressed='true'] {
    background: var(--bg-selected);
  }

  .page.month {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 300px;
    align-items: start;
    gap: var(--space-6);
  }
  .page.year > section {
    margin-top: 40px;
  }
  .page.year ul {
    columns: 320px;
    column-gap: 40px;
  }
  .months {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
    gap: 28px;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
    font-variant-numeric: tabular-nums;
  }
  th {
    padding: 4px 2px;
    color: var(--text-secondary);
    font-weight: 400;
    font-size: 13px;
  }
  .week {
    width: 30px;
    color: var(--text-tertiary);
    font-size: 12px;
  }
  .large td {
    height: 84px;
    padding: 6px;
    border: 1px solid var(--border);
    vertical-align: top;
    overflow: hidden;
  }
  .large th.week {
    vertical-align: top;
    padding-top: 10px;
  }
  .large .other {
    background: var(--surface-subtle);
  }
  .small td {
    padding: 1px 0;
    text-align: center;
    font-size: 13px;
  }
  .small th {
    overflow: hidden;
    font-size: 11px;
    white-space: nowrap;
  }
  .day {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    min-width: 26px;
    height: 26px;
    padding: 0 3px;
    border-radius: 13px;
  }
  .off .day {
    color: var(--text-secondary);
  }
  .large .holiday {
    background: var(--danger-bg);
  }
  .holiday .day {
    /* readable on the tint in both themes */
    color: color-mix(in srgb, var(--danger) 65%, var(--text));
    font-weight: 600;
  }
  .small .holiday:not([aria-current]) .day {
    background: var(--danger-bg);
  }
  .worked .day {
    border: 1px dashed var(--text-secondary);
  }
  [aria-current='date'] .day {
    background: var(--accent);
    color: var(--on-accent);
    font-weight: 600;
  }
  .name {
    display: -webkit-box;
    margin-top: 2px;
    overflow: hidden;
    font-size: 12px;
    line-height: 1.3;
    overflow-wrap: break-word;
    hyphens: auto;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
  .open {
    margin-bottom: var(--space-2);
    padding: 4px 6px;
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    font-weight: 600;
    cursor: pointer;
  }
  .open:hover {
    background: var(--hover-overlay);
  }

  h3 {
    margin: 0 0 var(--space-4);
    font-size: 15px;
    font-weight: 600;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: grid;
    grid-template-columns: 96px minmax(0, 1fr);
    gap: var(--space-4);
    padding: 6px 0;
    break-inside: avoid;
  }
  .when {
    color: var(--text-secondary);
    font-size: 14px;
    line-height: 22px;
  }
  li p {
    margin: 0;
  }
  li small {
    display: block;
    color: var(--text-secondary);
    font-size: 13px;
  }
  .notes {
    display: grid;
    gap: var(--space-3);
    margin-top: var(--space-5);
  }
  .notes p {
    font-size: 13px;
  }

  @media (max-width: 860px) {
    .page.month {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  /* the days keep their colour, the list says the names */
  @media (max-width: 600px) {
    .bar {
      gap: var(--space-3);
    }
    .turn {
      flex: 1 1 100%;
      justify-content: space-between;
      margin-inline: -10px;
    }
    .large td {
      height: 48px;
      padding: 4px 0;
      text-align: center;
    }
    .large .name {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    .large th {
      font-size: 11px;
    }
    .large th.week {
      width: 24px;
      padding-top: 8px;
    }
    .open {
      min-height: 44px;
    }
  }
</style>
