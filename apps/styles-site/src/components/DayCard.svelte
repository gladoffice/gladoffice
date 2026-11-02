<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // The calendar's day card (docs/spec/styles-site.md, Today's style, The calendar): a desk
  // calendar's sheet with the template in use, its day in several calendars, the other
  // occasions of that day and what can be done with the template (OccasionActions).
  import {
    dayRows,
    occasionsOn,
    partsOf,
    showMonth,
    type CalendarData,
    type DayStrings,
  } from '../lib/day-card'
  import { occasion, type OccasionLinks, type OccasionStrings } from '../lib/occasion.svelte'
  import OccasionActions from './OccasionActions.svelte'

  interface Props {
    lang: string
    /** the card's day, YYYY-MM-DD */
    day: string
    data: CalendarData | undefined
    /** the month shown (0-11) and its year */
    year: number
    month: number
    strings: { card: string; also: string; on: string; show: string; showAll: string }
    dayStrings: DayStrings
    occasionStrings: OccasionStrings
    links: OccasionLinks
    /** moves the month to the card's day */
    onshowmonth: () => void
  }
  const {
    lang,
    day,
    data,
    year,
    month,
    strings,
    dayStrings,
    occasionStrings: os,
    links,
    onshowmonth,
  }: Props = $props()

  const date = $derived.by(() => {
    const [y, m, d] = partsOf(day)
    return new Date(y, m - 1, d)
  })
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(lang, options).format(date)
  /** the day's number alone, as a desk calendar's sheet shows it (no "日" after it) */
  const dayNumber = $derived(
    new Intl.DateTimeFormat(lang, { day: 'numeric' })
      .formatToParts(date)
      .find((p) => p.type === 'day')?.value ?? String(date.getDate()),
  )
  const rows = $derived(dayRows(day, lang, dayStrings, data?.c))
  /** the template's thumbnail; a template without one shows none */
  let missing = $state('')
  const thumb = $derived(
    occasion.current && data?.tb ? data.tb.replace('__ID__', occasion.current.template) : '',
  )
  /** the day's other occasions: not the one in use, nor (in the default look) today's, which
   * "Back to today's template" offers */
  const others = $derived(
    occasionsOn(data, day)
      .map((i) => data!.o[i]!)
      .filter((o) => o[0] !== (occasion.current ?? occasion.today)?.id),
  )
  const moveMonth = $derived(showMonth(occasion, day, year, month))
  /** the first few of them, "+n" showing the rest (for the card's day only) */
  const FEW = 3
  let allOn = $state('')
  const shownOthers = $derived(allOn === day ? others : others.slice(0, FEW))
  /** today's template, offered when another occasion or the default look is in use */
  const back = $derived(occasion.mode !== 'today' && occasion.today ? occasion.today : null)
</script>

<!-- the change actions, quiet text buttons: beside "Template in use" (above it when the card is
     narrow), or under the default look's line -->
{#snippet changes(none: boolean)}
  <ul class="day-changes">
    {#if none}
      <li class="g-change">
        <button type="button" class="occasion-item" onclick={() => occasion.useNone()}
          >{os.useNone}</button
        >
      </li>
    {/if}
    {#if back}
      <li class="g-change">
        <button
          type="button"
          class="occasion-item"
          class:primary={!occasion.current}
          onclick={() => occasion.backToToday()}
          >{os.backToToday.replace('{name}', back.name)}</button
        >
      </li>
    {/if}
  </ul>
{/snippet}

<aside class="day-card" aria-label={strings.card}>
  <div class="day-sheet">
    <div class="day-template" aria-live="polite">
      {#if occasion.current}
        <div class="day-in-use">
          <div class="day-in-use-text">
            <p class="day-label">{os.inUse}</p>
            <h2 class="day-name">{occasion.current.name}</h2>
          </div>
          {@render changes(true)}
        </div>
        {#if thumb && missing !== thumb}
          <img
            class="day-thumb"
            src={thumb}
            alt=""
            width="320"
            height="200"
            decoding="async"
            onerror={() => (missing = thumb)}
          />
        {/if}
      {:else}
        <p class="day-none">{os.noneInUse}</p>
        {#if back}{@render changes(false)}{/if}
      {/if}
    </div>

    <div class="day-date">
      <p class="day-big">
        <span class="day-number">{dayNumber}</span>
        <span class="day-words">
          <span class="day-weekday">{format({ weekday: 'long' })}</span>
          <span class="day-month">{format({ month: 'long', year: 'numeric' })}</span>
        </span>
      </p>
      {#if rows.length}
        <dl class="day-rows">
          {#each rows as r (r.label)}
            <div class="day-row">
              <dt>{r.label}</dt>
              <dd>{r.value}</dd>
            </div>
          {/each}
        </dl>
      {/if}
    </div>

    {#if others.length}
      <div class="day-others">
        <p class="day-label">{occasion.current ? strings.also : strings.on}</p>
        <ul>
          {#each shownOthers as o (o[0])}
            <li>
              <button
                type="button"
                class="calendar-occasion"
                title={strings.show.replace('{name}', o[1])}
                onclick={() => void occasion.choose(o[0], day)}>{o[1]}</button
              >
            </li>
          {/each}
          {#if shownOthers.length < others.length}
            <li>
              <button
                type="button"
                class="calendar-occasion day-more"
                aria-label={strings.showAll}
                title={strings.showAll}
                onclick={() => (allOn = day)}>+{(others.length - FEW).toLocaleString(lang)}</button
              >
            </li>
          {/if}
        </ul>
      </div>
    {/if}

    <OccasionActions strings={os} {links} changes={false}>
      {#snippet extra()}
        {#if moveMonth}
          <li class="g-change">
            <a
              class="occasion-item"
              href={`?month=${day.slice(0, 7)}`}
              onclick={(e) => {
                if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
                e.preventDefault()
                onshowmonth()
              }}>{os.showMonth}</a
            >
          </li>
        {/if}
      {/snippet}
    </OccasionActions>
  </div>
</aside>
