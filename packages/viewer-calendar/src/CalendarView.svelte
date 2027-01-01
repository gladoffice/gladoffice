<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Attachment } from 'svelte/attachments'
  import { SvelteSet } from 'svelte/reactivity'
  import { besideFocus, focusedItem, nearView } from '@gladoffice/ui/in-view'
  import {
    firstWeekday as weekStart,
    monthDays,
    weekdayNames as weekdays,
  } from '@gladoffice/i18n/calendar'
  import { text, uiLang, type Strings } from './i18n'
  import { expand, type CalEvent, type Occurrence } from './ics'
  import { describeRule } from './rule-text'
  import { lastDay } from './table'

  /**
   * The events of an ics file (docs/spec/viewers.md, Calendar and contacts): a list by date
   * and a month view; choosing an event shows its details beside them.
   */
  let {
    events,
    todos,
    lang,
    strings,
  }: { events: CalEvent[]; todos: number; lang: string; strings: Strings } = $props()

  const DAY = 86_400_000
  const t = (key: keyof Strings, params?: { count: number }) =>
    text(strings, uiLang(lang), key, params)

  let mode = $state<'list' | 'month'>('list')
  // raw: a proxied occurrence would never be `===` the event it was chosen from
  let selected = $state.raw<Occurrence | null>(null)

  /** the first month shown: this month while the calendar runs, else its first event's month */
  function firstMonth(): { y: number; m: number } {
    const now = new Date()
    let first = Infinity
    let last = -Infinity
    for (const { start, end, rule, allDay } of events) {
      // an all-day date is midnight UTC, the evening before in America
      const from = allDay
        ? new Date(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate())
        : start
      first = Math.min(first, from.getTime())
      const endless = rule && !rule.count && !rule.until
      last = Math.max(last, endless ? Infinity : (rule?.until ?? end.getTime()))
    }
    const at =
      events.length && (now.getTime() < first || now.getTime() > last) ? new Date(first) : now
    return { y: at.getFullYear(), m: at.getMonth() }
  }
  let shown = $state(firstMonth())

  const firstWeekday = $derived(weekStart(lang))

  /** a day's key in the reader's calendar */
  const localKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
  const utcKey = (date: Date) =>
    `${date.getUTCFullYear()}-${date.getUTCMonth()}-${date.getUTCDate()}`

  const grid = $derived.by(() => {
    const days = monthDays(shown.y, shown.m, firstWeekday)
    const from = new Date(days[0]!.getTime() - DAY)
    const to = new Date(days[days.length - 1]!.getTime() + 2 * DAY)
    const byDay = new Map<string, Occurrence[]>()
    const add = (key: string, occurrence: Occurrence) => {
      const items = byDay.get(key)
      if (items) items.push(occurrence)
      else byDay.set(key, [occurrence])
    }
    for (const occurrence of expand(events, from, to)) {
      if (occurrence.event.allDay) {
        const end = lastDay({ ...occurrence.event, start: occurrence.start, end: occurrence.end })
        for (let at = occurrence.start.getTime(); at <= end.getTime(); at += DAY)
          add(utcKey(new Date(at)), occurrence)
      } else add(localKey(occurrence.start), occurrence)
    }
    return days.map((date) => ({
      date,
      inMonth: date.getMonth() === shown.m,
      items: byDay.get(localKey(date)) ?? [],
    }))
  })

  const weekdayNames = $derived(weekdays(lang, firstWeekday))
  const monthTitle = $derived(
    new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric' }).format(
      new Date(shown.y, shown.m, 1),
    ),
  )

  /** how many events of the list are drawn or left out together */
  const BLOCK = 100

  /**
   * The events in start order, in blocks, grouped by their first day; of a day that goes on in
   * the next block, each part knows the events before it (`from`) and those of the whole day.
   */
  const blocks = $derived.by(() => {
    type Part = { day: { label: string; total: number }; from: number; items: CalEvent[] }
    const out: { days: Part[]; count: number }[] = []
    const local = new Intl.DateTimeFormat(lang, { dateStyle: 'full' })
    const utc = new Intl.DateTimeFormat(lang, { dateStyle: 'full', timeZone: 'UTC' })
    let day = { label: '', total: 0 }
    for (const event of [...events].sort((a, b) => a.start.getTime() - b.start.getTime())) {
      const label = (event.allDay ? utc : local).format(event.start)
      if (!out.length || out.at(-1)!.count === BLOCK) out.push({ days: [], count: 0 })
      const block = out.at(-1)!
      if (label !== day.label) day = { label, total: 0 }
      if (block.days.at(-1)?.day !== day) block.days.push({ day, from: day.total, items: [] })
      block.days.at(-1)!.items.push(event)
      day.total++
      block.count++
    }
    return out
  })

  /** the blocks near the screen, which are drawn; the first is, before any scrolling */
  const near = new SvelteSet([0])
  /** the block with the focus */
  let focused = $state(-1)
  const beside = $derived(besideFocus(focused, blocks.length))
  const isDrawn = (i: number) => near.has(i) || beside.includes(i)
  /** the heights of blocks drawn before, which they keep while they are not */
  const heights: number[] = []
  const heightOf = (i: number) =>
    isDrawn(i)
      ? undefined
      : `${heights[i] ?? blocks[i]!.count * 36 + blocks[i]!.days.length * 40}px`

  const drawnNear =
    (i: number): Attachment<HTMLElement> =>
    (node) =>
      nearView(
        (isNear) => {
          if (isNear) near.add(i)
          else if (near.has(i)) {
            heights[i] = node.offsetHeight
            near.delete(i)
          }
        },
        { scrollMargin: '600px' },
      )(node)

  // one for the whole list: making a formatter for every event froze a long calendar for 20 s
  const clock = $derived(new Intl.DateTimeFormat(lang, { timeStyle: 'short' }))
  const time = (date: Date) => clock.format(date)

  function when(occurrence: Occurrence): string {
    const { event, start, end } = occurrence
    if (event.allDay) {
      const format = new Intl.DateTimeFormat(lang, { dateStyle: 'full', timeZone: 'UTC' })
      const last = lastDay({ ...event, start, end })
      return last.getTime() > start.getTime()
        ? format.formatRange(start, last)
        : format.format(start)
    }
    const format = new Intl.DateTimeFormat(lang, { dateStyle: 'full', timeStyle: 'short' })
    return end.getTime() > start.getTime() ? format.formatRange(start, end) : format.format(start)
  }

  function move(step: number) {
    const date = new Date(shown.y, shown.m + step, 1)
    shown = { y: date.getFullYear(), m: date.getMonth() }
  }

  const isSelected = (occurrence: Occurrence) =>
    selected?.event === occurrence.event && selected.start.getTime() === occurrence.start.getTime()
</script>

<div class="vc-calendar">
  <div class="vc-bar">
    <div class="vc-modes" role="group">
      <button type="button" aria-pressed={mode === 'list'} onclick={() => (mode = 'list')}
        >{t('list')}</button
      >
      <button type="button" aria-pressed={mode === 'month'} onclick={() => (mode = 'month')}
        >{t('month')}</button
      >
    </div>
    {#if mode === 'month'}
      <button type="button" aria-label={t('previousMonth')} onclick={() => move(-1)}>‹</button>
      <h2 class="vc-month-title" aria-live="polite">{monthTitle}</h2>
      <button type="button" aria-label={t('nextMonth')} onclick={() => move(1)}>›</button>
    {/if}
  </div>
  <div class="vc-body">
    <div class="vc-main" {@attach focusedItem((item) => (focused = Number(item ?? -1)))}>
      {#if todos}
        <p class="vc-empty">{t('todosLeftOut', { count: todos })}</p>
      {/if}
      {#if mode === 'list'}
        {#if !events.length}
          <p class="vc-empty">{t('noEvents')}</p>
        {/if}
        {#each blocks as block, i (i)}
          <div data-list-item={i} style:height={heightOf(i)} {@attach drawnNear(i)}>
            {#if isDrawn(i)}
              {#each block.days as { day, from, items }, d (d)}
                <section class="vc-day">
                  {#if !from}<h3>{day.label}</h3>{/if}
                  <ul aria-label={day.label}>
                    {#each items as event, e (e)}
                      {@const occurrence = { event, start: event.start, end: event.end }}
                      <li aria-setsize={day.total} aria-posinset={from + e + 1}>
                        <button
                          type="button"
                          class="vc-event"
                          aria-pressed={isSelected(occurrence)}
                          onclick={() => (selected = occurrence)}
                          data-calendar-event
                        >
                          <span class="vc-time"
                            >{event.allDay ? t('allDay') : time(event.start)}</span
                          >
                          <span class="vc-summary">{event.summary || t('untitled')}</span>
                          {#if event.rule}
                            <span class="vc-rule">{describeRule(event.rule, strings, lang)}</span>
                          {/if}
                        </button>
                      </li>
                    {/each}
                  </ul>
                </section>
              {/each}
            {/if}
          </div>
        {/each}
      {:else}
        <div class="vc-grid" role="grid" aria-label={monthTitle}>
          <div class="vc-row" role="row">
            {#each weekdayNames as name, i (i)}
              <div class="vc-weekday" role="columnheader">{name}</div>
            {/each}
          </div>
          {#each Array.from( { length: grid.length / 7 }, (_, w) => grid.slice(w * 7, w * 7 + 7) ) as week, w (w)}
            <div class="vc-row" role="row">
              {#each week as cell (cell.date.getTime())}
                <div
                  class="vc-cell"
                  class:vc-out={!cell.inMonth}
                  role="gridcell"
                  data-calendar-day={cell.date.getDate()}
                >
                  <span class="vc-date">{cell.date.getDate()}</span>
                  {#each cell.items as occurrence, i (i)}
                    <button
                      type="button"
                      class="vc-chip"
                      aria-pressed={isSelected(occurrence)}
                      onclick={() => (selected = occurrence)}
                      data-calendar-occurrence
                    >
                      {#if !occurrence.event.allDay}<span class="vc-time"
                          >{time(occurrence.start)}</span
                        >{/if}
                      {occurrence.event.summary || t('untitled')}
                    </button>
                  {/each}
                </div>
              {/each}
            </div>
          {/each}
        </div>
      {/if}
    </div>
    {#if selected}
      <aside class="vc-details" aria-label={t('details')} data-calendar-details>
        <h2>{selected.event.summary || t('untitled')}</h2>
        <dl>
          <dt>{t('start')}</dt>
          <dd>{when(selected)}</dd>
          {#if selected.event.location}
            <dt>{t('location')}</dt>
            <dd>{selected.event.location}</dd>
          {/if}
          {#if selected.event.organizer}
            <dt>{t('organizer')}</dt>
            <dd>{selected.event.organizer}</dd>
          {/if}
          {#if selected.event.rule}
            <dt>{t('repeats')}</dt>
            <dd>{describeRule(selected.event.rule, strings, lang)}</dd>
          {/if}
          {#if selected.event.description}
            <dt>{t('description')}</dt>
            <dd class="vc-text">{selected.event.description}</dd>
          {/if}
        </dl>
      </aside>
    {/if}
  </div>
</div>

<style>
  .vc-calendar {
    display: flex;
    flex-direction: column;
    height: 100%;
    color: var(--text);
  }
  .vc-bar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-4);
    border-bottom: 1px solid var(--border);
  }
  .vc-modes {
    display: flex;
  }
  button {
    cursor: pointer;
    font: inherit;
    color: var(--text);
  }
  .vc-bar button {
    padding: var(--space-1) var(--space-3);
    border: 1px solid var(--border);
    background: var(--surface);
    border-radius: var(--radius-sm);
  }
  .vc-modes button:first-child {
    border-radius: var(--radius-sm) 0 0 var(--radius-sm);
  }
  .vc-modes button:last-child {
    border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
    border-left: 0;
  }
  .vc-bar button:hover {
    background: var(--bg-hover);
  }
  .vc-bar button[aria-pressed='true'] {
    background: var(--active-bg);
  }
  .vc-month-title {
    margin: 0;
    font-size: var(--text-md);
    font-weight: 600;
    min-width: 10em;
    text-align: center;
  }
  .vc-body {
    display: flex;
    flex: 1;
    min-height: 0;
    flex-wrap: wrap;
  }
  .vc-main {
    flex: 3 1 320px;
    min-width: 0;
    overflow: auto;
    padding: var(--space-3) var(--space-4);
  }
  .vc-empty {
    color: var(--text-muted);
  }
  .vc-day h3 {
    margin: var(--space-3) 0 var(--space-1);
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--text-muted);
  }
  .vc-day ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .vc-event {
    display: grid;
    grid-template-columns: 6em 1fr;
    gap: 0 var(--space-3);
    width: 100%;
    text-align: start;
    padding: var(--space-2);
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
  }
  .vc-event:hover,
  .vc-chip:hover {
    background: var(--bg-hover);
  }
  .vc-event[aria-pressed='true'],
  .vc-chip[aria-pressed='true'] {
    background: var(--active-bg);
  }
  .vc-time {
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .vc-summary {
    overflow-wrap: anywhere;
  }
  .vc-rule {
    grid-column: 2;
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .vc-grid {
    display: flex;
    flex-direction: column;
    min-width: 280px;
  }
  .vc-row {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
  }
  .vc-weekday {
    padding: var(--space-1);
    font-size: var(--text-sm);
    color: var(--text-muted);
    text-align: center;
  }
  .vc-cell {
    min-height: 5.5em;
    padding: var(--space-1);
    border: 1px solid var(--border-subtle);
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .vc-out {
    background: var(--surface-subtle);
    color: var(--text-muted);
  }
  .vc-date {
    font-size: var(--text-sm);
  }
  .vc-chip {
    display: block;
    width: 100%;
    text-align: start;
    font-size: var(--text-xs);
    padding: 1px var(--space-1);
    border: 0;
    border-radius: var(--radius-sm);
    background: var(--surface-subtle);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .vc-details {
    flex: 1 1 260px;
    min-width: 0;
    overflow: auto;
    padding: var(--space-3) var(--space-4);
    border-left: 1px solid var(--border);
  }
  .vc-details h2 {
    margin: 0 0 var(--space-2);
    font-size: var(--text-lg);
    overflow-wrap: anywhere;
  }
  .vc-details dl {
    margin: 0;
  }
  .vc-details dt {
    margin-top: var(--space-2);
    font-size: var(--text-sm);
    color: var(--text-muted);
  }
  .vc-details dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .vc-text {
    white-space: pre-wrap;
  }
</style>
