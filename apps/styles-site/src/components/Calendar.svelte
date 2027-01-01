<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // The calendar of occasions (docs/spec/styles-site.md, Today's style, The calendar): a
  // month of the occasions that have templates, 1901-2100; pressing one makes it the site's
  // choice (lib/occasion.svelte.ts) with its day. Beside the month the day card (DayCard).
  import { onMount } from 'svelte'
  import {
    cardDay,
    isoOf,
    occasionsOn,
    partsOf,
    type CalendarData,
    type DayStrings,
  } from '../lib/day-card'
  import { occasion, type OccasionLinks, type OccasionStrings } from '../lib/occasion.svelte'
  import DayCard from './DayCard.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'

  interface Props {
    lang: string
    /** `/styles/t/calendar-<lang>-<hash>.json`: the movable dates and tables (`calendarData`, lib/data.ts) */
    data: string
    strings: Record<
      | 'previous'
      | 'next'
      | 'thisMonth'
      | 'month'
      | 'year'
      | 'show'
      | 'card'
      | 'also'
      | 'on'
      | 'showAll',
      string
    >
    dayStrings: DayStrings
    occasionStrings: OccasionStrings
    links: OccasionLinks
  }
  const { lang, data, strings, dayStrings, occasionStrings: os, links }: Props = $props()

  const FIRST = 1901
  const LAST = 2100

  let movable = $state.raw<CalendarData | undefined>()
  let year = $state(new Date().getFullYear())
  let month = $state(new Date().getMonth())

  const monthOptions = Array.from({ length: 12 }, (_, m) => ({
    value: m,
    label: new Intl.DateTimeFormat(lang, { month: 'long' }).format(new Date(2001, m, 1)),
  }))
  const yearOptions = Array.from({ length: LAST - FIRST + 1 }, (_, y) => ({
    value: FIRST + y,
    label: (FIRST + y).toString(),
  }))
  // weeks start on Monday in every language (owner, 2026-11-01); 2001-01-01 was a Monday
  const weekdays = Array.from({ length: 7 }, (_, d) =>
    new Intl.DateTimeFormat(lang, { weekday: 'short' }).format(new Date(2001, 0, 1 + d)),
  )
  const headingFormat = new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric' })
  const heading = $derived(headingFormat.format(new Date(year, month, 1)))
  /** the title's parts in the language's order ("November 2026", "2026年11月"): the month and
   * the year each a Select, transparent over its text, the rest plain */
  const headingParts = $derived(headingFormat.formatToParts(new Date(year, month, 1)))
  const dayLabel = (d: number) =>
    new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', weekday: 'long' }).format(
      new Date(year, month, d),
    )

  /** each day of the month with the occasions on it */
  const days = $derived.by(() => {
    const count = new Date(year, month + 1, 0).getDate()
    return Array.from({ length: count }, (_, i) => ({
      day: i + 1,
      items: occasionsOn(movable, isoOf(year, month, i + 1)),
    }))
  })
  const lead = $derived((new Date(year, month, 1).getDay() + 6) % 7)
  /** today: the head's day (`?today=` for another), else the browser's */
  const today = $derived(
    occasion.day || isoOf(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()),
  )
  const isToday = (d: number) => isoOf(year, month, d) === today
  /** the card's day (today, the chosen occasion's day, today in the default look) */
  const day = $derived(
    cardDay(
      { mode: occasion.mode, current: occasion.current, date: occasion.date, day: today },
      movable,
    ),
  )
  /** the occasion pressed in a day cell: the one in use, on the card's day */
  const pressed = (id: string, d: number) =>
    occasion.current?.id === id && day === isoOf(year, month, d)

  function address() {
    const params = new URLSearchParams(location.search)
    params.set('month', isoOf(year, month, 1).slice(0, 7))
    history.replaceState(history.state, '', `${location.pathname}?${params}`)
  }
  function goTo(y: number, m: number) {
    const t = y * 12 + m
    const lo = FIRST * 12
    const hi = LAST * 12 + 11
    const clamped = Math.min(hi, Math.max(lo, t))
    year = Math.floor(clamped / 12)
    month = clamped % 12
    address()
  }
  function choose(id: string, d: number) {
    void occasion.choose(id, isoOf(year, month, d))
  }
  const toDay = (iso: string) => {
    const [y, m] = partsOf(iso)
    goTo(y, m - 1)
  }

  onMount(() => {
    const asked = /^(\d{4})-(\d\d)$/.exec(new URLSearchParams(location.search).get('month') ?? '')
    if (asked) goTo(Number(asked[1]), Number(asked[2]) - 1)
    // without a month asked for, today's (the head's day)
    void occasion.init(lang).then(() => {
      if (!asked) toDay(today)
    })
    fetch(data)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: CalendarData) => (movable = d))
      .catch(() => (movable = { y0: 0, y1: -1, d: {}, o: [] }))
  })
</script>

<!-- drawn once the theme and the dates are in, all at once: nothing moves after -->
{#if occasion.ready && movable}
  <div class="calendar-layout">
    <DayCard
      {lang}
      {day}
      data={movable}
      {year}
      {month}
      strings={{
        card: strings.card,
        also: strings.also,
        on: strings.on,
        show: strings.show,
        showAll: strings.showAll,
      }}
      {dayStrings}
      occasionStrings={os}
      {links}
      onshowmonth={() => toDay(day)}
    />
    <div class="calendar">
      <!-- previous, the title, next, then This month; the title's month and year open their lists -->
      <div class="calendar-bar">
        <button
          type="button"
          class="calendar-step calendar-previous"
          aria-label={strings.previous}
          title={strings.previous}
          disabled={year === FIRST && month === 0}
          onclick={() => goTo(year, month - 1)}>‹</button
        >
        <h2 class="calendar-heading" aria-label={heading}>
          {#each headingParts as part, k (k)}
            {#if part.type === 'month'}
              <span class="calendar-part"
                ><span aria-hidden="true">{part.value}</span><Select
                  id="calendar-month"
                  class="calendar-pick"
                  aria-label={strings.month}
                  title={strings.month}
                  value={month}
                  options={monthOptions}
                  onchange={(e) => goTo(year, Number(e.currentTarget.value))}
                /></span
              >
            {:else if part.type === 'year'}
              <span class="calendar-part"
                ><span aria-hidden="true">{part.value}</span><Select
                  id="calendar-year"
                  class="calendar-pick"
                  aria-label={strings.year}
                  title={strings.year}
                  value={year}
                  options={yearOptions}
                  onchange={(e) => goTo(Number(e.currentTarget.value), month)}
                /></span
              >
            {:else}<span aria-hidden="true">{part.value}</span>{/if}
          {/each}
        </h2>
        <button
          type="button"
          class="calendar-step calendar-next"
          aria-label={strings.next}
          title={strings.next}
          disabled={year === LAST && month === 11}
          onclick={() => goTo(year, month + 1)}>›</button
        >
        <button type="button" class="calendar-this-month" onclick={() => toDay(today)}
          >{strings.thisMonth}</button
        >
        <span class="sr calendar-live" aria-live="polite">{heading}</span>
      </div>
      <ol class="calendar-weekdays" aria-hidden="true">
        {#each weekdays as name (name)}<li>{name}</li>{/each}
      </ol>
      <ol class="calendar-days" style:--lead={lead}>
        {#each days as d (d.day)}
          <li
            class="calendar-day"
            class:empty={!d.items.length}
            class:is-today={isToday(d.day)}
            aria-current={isToday(d.day) ? 'date' : undefined}
          >
            <span class="calendar-date" aria-hidden="true">{d.day}</span>
            <span class="sr">{dayLabel(d.day)}</span>
            {#if d.items.length}
              <ul class="calendar-items">
                {#each d.items as i (i)}
                  {@const o = movable!.o[i]!}
                  <li>
                    <button
                      type="button"
                      class="calendar-occasion"
                      aria-pressed={pressed(o[0], d.day)}
                      title={strings.show.replace('{name}', o[1])}
                      onclick={() => choose(o[0], d.day)}>{o[1]}</button
                    >
                  </li>
                {/each}
              </ul>
            {/if}
          </li>
        {/each}
      </ol>
    </div>
  </div>
{/if}
