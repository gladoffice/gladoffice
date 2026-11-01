<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // The calendar of occasions (docs/spec/styles-site.md, Today's style, The calendar): a
  // month of the occasions that have templates, 1901-2100; pressing one makes it the site's
  // choice (lib/occasion.svelte.ts) with its day. Above the month, the template in use and
  // what can be done with it (OccasionActions).
  import { onMount } from 'svelte'
  import { occasion, type OccasionLinks, type OccasionStrings } from '../lib/occasion.svelte'
  import OccasionActions from './OccasionActions.svelte'

  interface Props {
    lang: string
    /** `/styles/t/calendar-<hash>.json`: the movable dates (`calendarData`, lib/today.mjs) */
    data: string
    strings: Record<'previous' | 'next' | 'today' | 'month' | 'year' | 'show', string>
    occasionStrings: OccasionStrings
    links: OccasionLinks
  }
  const { lang, data, strings, occasionStrings: os, links }: Props = $props()

  const FIRST = 1901
  const LAST = 2100

  /** [id, name in the page language, MMDD of a fixed date or ""] */
  type Occasion = [string, string, string]
  /** the language's calendar data (`calendarData` and the occasions, lib/data.ts) */
  interface Movable {
    y0: number
    y1: number
    d: Record<string, string[]>
    o: Occasion[]
  }

  let movable = $state.raw<Movable | undefined>()
  let year = $state(new Date().getFullYear())
  let month = $state(new Date().getMonth())

  const pad = (n: number) => String(n).padStart(2, '0')
  const monthNames = Array.from({ length: 12 }, (_, m) =>
    new Intl.DateTimeFormat(lang, { month: 'long' }).format(new Date(2001, m, 1)),
  )
  // weeks start on Monday in every language (owner, 2026-11-01); 2001-01-01 was a Monday
  const weekdays = Array.from({ length: 7 }, (_, d) =>
    new Intl.DateTimeFormat(lang, { weekday: 'short' }).format(new Date(2001, 0, 1 + d)),
  )
  const heading = $derived(
    new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric' }).format(
      new Date(year, month, 1),
    ),
  )
  const dayLabel = (d: number) =>
    new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', weekday: 'long' }).format(
      new Date(year, month, d),
    )

  /** each day of the month with the occasions on it */
  const days = $derived.by(() => {
    const occasions = movable?.o ?? []
    const count = new Date(year, month + 1, 0).getDate()
    const out: { day: number; items: number[] }[] = []
    for (let day = 1; day <= count; day++) {
      const key = pad(month + 1) + pad(day)
      const items: number[] = []
      occasions.forEach((o, i) => {
        if (o[2] === key) items.push(i)
        else if (!o[2] && movable) {
          const dates = movable.d[o[0]]?.[year - movable.y0]
          if (dates && dates.split(',').includes(key)) items.push(i)
        }
      })
      out.push({ day, items })
    }
    return out
  })
  const lead = $derived((new Date(year, month, 1).getDay() + 6) % 7)
  /** a YYYY-MM-DD as a local date */
  const dateOf = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number)
    return new Date(y!, m! - 1, d)
  }
  /** today: the head's day (`?today=` for another), else the browser's */
  const now = $derived(occasion.day ? dateOf(occasion.day) : new Date())
  const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`
  const isToday = (d: number) =>
    year === now.getFullYear() && month === now.getMonth() && d === now.getDate()

  /** the first date of an occasion in a year, from the calendar data */
  function firstDate(id: string, y: number): string {
    const row = movable?.o.find((x) => x[0] === id)
    if (!row) return ''
    const md = row[2] || movable!.d[id]?.[y - movable!.y0]?.split(',')[0] || ''
    return md ? `${y}-${md.slice(0, 2)}-${md.slice(2)}` : ''
  }
  /** the day of the template in use: today for today's, the day it was chosen from, else its first date this year */
  const inUseDay = $derived(
    !occasion.current
      ? ''
      : occasion.mode === 'today'
        ? occasion.day
        : occasion.date || firstDate(occasion.current.id, now.getFullYear()),
  )
  const longDate = (iso: string) =>
    new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', year: 'numeric' }).format(
      dateOf(iso),
    )
  /** the occasion pressed in a day cell: the one in use, on its day */
  const pressed = (id: string, d: number) =>
    occasion.current?.id === id && inUseDay === iso(year, month, d)

  function address() {
    const params = new URLSearchParams(location.search)
    params.set('month', `${year}-${pad(month + 1)}`)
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
    void occasion.choose(id, iso(year, month, d))
  }
  /** an unmodified primary click on a link that moves the calendar */
  const plain = (e: MouseEvent) =>
    !(e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) && (e.preventDefault(), true)

  onMount(() => {
    const asked = /^(\d{4})-(\d\d)$/.exec(new URLSearchParams(location.search).get('month') ?? '')
    if (asked) goTo(Number(asked[1]), Number(asked[2]) - 1)
    // without a month asked for, today's (the head's day)
    void occasion.init(lang).then(() => {
      if (asked) return
      year = now.getFullYear()
      month = now.getMonth()
    })
    fetch(data)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: Movable) => (movable = d))
      .catch(() => (movable = { y0: 0, y1: -1, d: {}, o: [] }))
  })
</script>

{#if occasion.ready}
  <section class="today" aria-live="polite">
    {#if occasion.current}
      <p class="today-line">
        <span class="today-label">{os.inUse}</span>
        <strong class="today-name">{occasion.current.name}</strong>
        {#if inUseDay}
          {@const [y, m] = inUseDay.split('-').map(Number)}
          <a
            class="today-date"
            href={`?month=${inUseDay.slice(0, 7)}`}
            onclick={(e) => plain(e) && goTo(y!, m! - 1)}>{longDate(inUseDay)}</a
          >
        {/if}
      </p>
    {:else}
      <p class="today-line">{os.noneInUse}</p>
    {/if}
    <OccasionActions strings={os} {links} />
  </section>
  <div class="calendar">
    <div class="calendar-bar">
      <h2 class="calendar-heading" aria-live="polite">{heading}</h2>
      <div class="calendar-nav">
        <button
          type="button"
          class="calendar-step"
          aria-label={strings.previous}
          title={strings.previous}
          disabled={year === FIRST && month === 0}
          onclick={() => goTo(year, month - 1)}>‹</button
        >
        <label class="sr" for="calendar-month">{strings.month}</label>
        <select
          id="calendar-month"
          value={month}
          onchange={(e) => goTo(year, Number(e.currentTarget.value))}
        >
          {#each monthNames as name, m (m)}<option value={m}>{name}</option>{/each}
        </select>
        <label class="sr" for="calendar-year">{strings.year}</label>
        <select
          id="calendar-year"
          value={year}
          onchange={(e) => goTo(Number(e.currentTarget.value), month)}
        >
          {#each { length: LAST - FIRST + 1 } as _, k (k)}<option value={FIRST + k}
              >{(FIRST + k).toString()}</option
            >{/each}
        </select>
        <button
          type="button"
          class="calendar-step"
          aria-label={strings.next}
          title={strings.next}
          disabled={year === LAST && month === 11}
          onclick={() => goTo(year, month + 1)}>›</button
        >
        <button
          type="button"
          class="calendar-today"
          onclick={() => {
            goTo(now.getFullYear(), now.getMonth())
            occasion.backToToday()
          }}>{strings.today}</button
        >
      </div>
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
          <span class="calendar-date" aria-label={dayLabel(d.day)}>{d.day}</span>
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
{/if}
