<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // The calendar of occasions (docs/spec/styles-site.md, Today's style, The calendar): a
  // month of the occasions that have templates, 1901-2100; pressing one shows its template's
  // style on the page (the today script's `show`) and puts it in the address.
  import { onMount } from 'svelte'

  interface Props {
    lang: string
    /** `/styles/t/calendar-<hash>.json`: the movable dates (`calendarData`, lib/today.mjs) */
    data: string
    strings: Record<'previous' | 'next' | 'today' | 'month' | 'year' | 'show', string>
  }
  const { lang, data, strings }: Props = $props()

  const FIRST = 1901
  const LAST = 2100
  /** the languages whose weeks start on Sunday */
  const SUNDAY = ['en', 'ja', 'ko', 'pt', 'zh-TW']

  /** [id, name in the page language, MMDD of a fixed date or ""] */
  type Occasion = [string, string, string]
  interface Today {
    id: string | null
    show: (id: string, chosen: boolean) => void
  }
  /** the language's calendar data (`calendarData` and the occasions, lib/data.ts) */
  interface Movable {
    y0: number
    y1: number
    d: Record<string, string[]>
    o: Occasion[]
  }

  let api = $state.raw<Today | undefined>()
  let movable = $state.raw<Movable | undefined>()
  let year = $state(new Date().getFullYear())
  let month = $state(new Date().getMonth())
  let current = $state<string | null>(null)

  const pad = (n: number) => String(n).padStart(2, '0')
  const sundayFirst = SUNDAY.includes(lang)
  const monthNames = Array.from({ length: 12 }, (_, m) =>
    new Intl.DateTimeFormat(lang, { month: 'long' }).format(new Date(2001, m, 1)),
  )
  // 2001-01-07 was a Sunday
  const weekdays = Array.from({ length: 7 }, (_, d) =>
    new Intl.DateTimeFormat(lang, { weekday: 'short' }).format(
      new Date(2001, 0, 7 + ((d + (sundayFirst ? 0 : 1)) % 7)),
    ),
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
  const lead = $derived((new Date(year, month, 1).getDay() + (sundayFirst ? 0 : 6)) % 7)
  const now = new Date()
  const isToday = (d: number) =>
    year === now.getFullYear() && month === now.getMonth() && d === now.getDate()

  function address(occasion?: string) {
    const params = new URLSearchParams(location.search)
    params.set('month', `${year}-${pad(month + 1)}`)
    if (occasion) params.set('occasion', occasion)
    history.replaceState(null, '', `${location.pathname}?${params}`)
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
  function choose(id: string) {
    if (!api) return
    api.show(id, true)
    current = id
    address(id)
  }

  onMount(() => {
    api = (window as unknown as { gladofficeToday?: Today }).gladofficeToday
    current = api?.id ?? null
    const asked = /^(\d{4})-(\d\d)$/.exec(new URLSearchParams(location.search).get('month') ?? '')
    if (asked) goTo(Number(asked[1]), Number(asked[2]) - 1)
    fetch(data)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: Movable) => (movable = d))
      .catch(() => (movable = { y0: 0, y1: -1, d: {}, o: [] }))
  })
</script>

{#if api}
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
          onclick={() => goTo(now.getFullYear(), now.getMonth())}>{strings.today}</button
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
                    aria-pressed={current === o[0]}
                    title={strings.show.replace('{name}', o[1])}
                    onclick={() => choose(o[0])}>{o[1]}</button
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
