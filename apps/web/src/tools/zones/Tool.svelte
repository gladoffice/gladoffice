<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'
  import {
    changeNear,
    clockAt,
    commonWork,
    dayOf,
    daysApart,
    isZone,
    loadPlaces,
    momentOf,
    momentText,
    offsetAt,
    offsetText,
    WORK,
    workIn,
    type ClockChange,
    type Place,
    type Places,
    type Span,
  } from '@gladoffice/tools-core/zones'
  import DateField from '@gladoffice/ui/svelte/DateField.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { X } from 'lucide'
  import { messageForError } from '../../file-kind'
  import { currentLang } from '../../i18n/runtime.svelte'
  import { readQuery, writeQuery } from '../address'
  import { t as tools } from '../strings'
  import CopyButton from '../CopyButton.svelte'
  import { kept } from '../kept.svelte'
  import CityPicker from './CityPicker.svelte'
  import { t } from './strings'

  /** Several cities at one moment (docs/spec/tools.md, Time zones) */

  const KEY = 'gladoffice.tools.zones'
  // not a comma: "Washington, D.C." has one
  const SEPARATOR = ';'
  const MINUTE = 60_000
  /** the slider's step, and how far it goes at the end of a day */
  const QUARTER = 15 * MINUTE
  const thisMinute = () => Math.floor(Date.now() / MINUTE) * MINUTE

  const home = Intl.DateTimeFormat().resolvedOptions().timeZone
  const lang = $derived(currentLang())

  let places = $state.raw<Places>()
  let failure = $state.raw<unknown>()
  $effect(() => {
    let left = false
    loadPlaces(lang).then(
      (loaded) => {
        if (!left) places = loaded
      },
      (error) => (failure = error),
    )
    return () => (left = true)
  })

  /** the cities beside one's own, by their ids: a link's, else the kept ones */
  let others = $state.raw((readQuery().get('with') ?? readLocalPref(KEY) ?? '').split(SEPARATOR))
  function keep(ids: string[]) {
    others = ids
    writeLocalPref(KEY, ids.join(SEPARATOR))
    writeQuery({ with: ids.join(SEPARATOR) || undefined })
  }

  /** the moment follows the clock until another is chosen */
  const chosen = kept<{ moment?: number }>('zones', {})
  let clock = $state(thisMinute())
  const at = $derived(chosen.moment ?? clock)
  const live = $derived(chosen.moment === undefined)
  $effect(() => {
    if (!live) return
    clock = thisMinute()
    const timer = setInterval(() => (clock = thisMinute()), 1000)
    return () => clearInterval(timer)
  })
  const choose = (moment: number) => (chosen.moment = moment)

  const here = $derived(clockAt(home, at))
  const day = $derived(here.day)
  const span = $derived(dayOf(home, day))
  /** the slider's place, in minutes after the day began */
  const minute = $derived((at - span.from) / MINUTE)
  const slideTo = (moment: number) =>
    choose(Math.max(span.from, Math.min(span.to - QUARTER, moment)))

  function slideKey(event: KeyboardEvent & { currentTarget: HTMLElement }) {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const ahead = getComputedStyle(event.currentTarget).direction === 'rtl' ? -1 : 1
    const steps: Record<string, number> = {
      ArrowRight: ahead,
      ArrowLeft: -ahead,
      ArrowUp: 1,
      ArrowDown: -1,
      PageUp: 4,
      PageDown: -4,
    }
    const step = steps[event.key]
    if (!step) return
    event.preventDefault()
    // from 17:32 the next step is 17:45, the one before it 17:30
    const quarters = (at - span.from) / QUARTER
    const from = step > 0 ? Math.floor(quarters) : Math.ceil(quarters)
    slideTo(span.from + (from + step) * QUARTER)
  }

  /** a press or a drag on any city's day moves the one moment */
  function point(event: PointerEvent & { currentTarget: HTMLElement }) {
    if (event.type === 'pointerdown') {
      if (event.button !== 0) return
      event.currentTarget.setPointerCapture(event.pointerId)
    } else if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    const { left, width } = event.currentTarget.getBoundingClientRect()
    const part = (event.clientX - left) / width
    const along = getComputedStyle(event.currentTarget).direction === 'rtl' ? 1 - part : part
    const quarters = Math.round((along * (span.to - span.from)) / QUARTER)
    slideTo(span.from + quarters * QUARTER)
  }

  const time = (zone: string, moment: number) =>
    new Intl.DateTimeFormat(lang, { timeStyle: 'short', timeZone: zone }).format(moment)
  const date = (zone: string, moment: number) =>
    new Intl.DateTimeFormat(lang, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: zone,
    }).format(moment)
  const hour = (hours: number) =>
    new Intl.DateTimeFormat(lang, { timeStyle: 'short', timeZone: 'UTC' }).format(
      hours * 60 * MINUTE,
    )
  const length = (minutes: number) =>
    new Intl.NumberFormat(lang, {
      style: 'unit',
      unit: minutes % 60 ? 'minute' : 'hour',
      unitDisplay: 'long',
    }).format(minutes % 60 ? minutes : minutes / 60)
  function changeText(zone: string, { at: when, before, after }: ClockChange) {
    return t(after > before ? 'forward' : 'back', {
      time: length(Math.abs(after - before)),
      date: date(zone, when),
    })
  }

  const ownPlace = $derived(places?.of(home))
  // once each, and only what is a place: a link may hold anything
  const shown = $derived([
    ...new Map(
      [home, ...others].flatMap((id) => {
        const place = places?.of(id)
        return place && isZone(place.zone) ? [[place.id, place] as const] : []
      }),
    ).values(),
  ])
  // the days' drawings change with the day and the cities, not with the slider
  const rows = $derived(
    shown.map((place) => ({
      place,
      work: workIn(place.zone, span),
      change: changeNear(place.zone, momentOf(home, day, 12 * 60)),
    })),
  )
  const common = $derived(
    commonWork(
      shown.map(({ zone }) => zone),
      span,
    ),
  )
  const percent = (moment: number) => ((moment - span.from) / (span.to - span.from)) * 100
  const stretch = ({ from, to }: Span) =>
    `inset-inline-start: ${percent(from)}%; width: ${percent(to) - percent(from)}%`
  const ticks = $derived(
    [0, 6, 12, 18].map((hours) => ({
      // midnight is the day's own begin, also where the clocks skip it
      at: hours ? momentOf(home, day, hours * 60) : span.from,
      text: hour(hours),
    })),
  )

  const add = (place: Place) => keep([...shown.slice(1), place].map(({ id }) => id))
  const remove = (id: string) =>
    keep(
      shown
        .slice(1)
        .map((place) => place.id)
        .filter((each) => each !== id),
    )
</script>

{#if failure && !places}
  <p class="tool-failure" role="alert">{tools('failed', { error: messageForError(failure) })}</p>
{:else if places && ownPlace}
  <div class="tool-stack">
    <div class="tool-row">
      <div class="tool-field date">
        <label for="zones-date">{t('date')}</label>
        <DateField
          id="zones-date"
          bind:value={
            () => day,
            // an emptied field keeps the day
            (next) => next && choose(momentOf(home, next, here.minutes))
          }
          {lang}
          label={t('date')}
          labels={{
            choose: t('chooseDate'),
            previousMonth: t('previousMonth'),
            nextMonth: t('nextMonth'),
          }}
        />
      </div>
      <button
        type="button"
        class="tool-button"
        disabled={live}
        onclick={() => (chosen.moment = undefined)}>{t('now')}</button
      >
      <CopyButton text={momentText(shown, at, lang)} label={t('copy')} />
      <CityPicker {places} {at} taken={shown.map(({ id }) => id)} {time} {add} />
    </div>

    <div class="board">
      <div class="ruler">
        <div class="track">
          {#each ticks as tick (tick.text)}
            <span class="tick" style="inset-inline-start: {percent(tick.at)}%">{tick.text}</span>
          {/each}
          <input
            type="range"
            min="0"
            max={(span.to - span.from) / MINUTE - 1}
            step="1"
            value={minute}
            aria-label={t('time', { city: ownPlace.city })}
            aria-valuetext={time(home, at)}
            oninput={({ currentTarget }) => {
              slideTo(span.from + Math.round(Number(currentTarget.value) / 15) * QUARTER)
              // a move within the same quarter changes nothing, and the thumb goes back to it
              currentTarget.value = String((at - span.from) / MINUTE)
            }}
            onkeydown={slideKey}
          />
        </div>
      </div>
      <ul>
        {#each rows as { place, work, change }, row (place.id)}
          <li data-zone={place.zone}>
            <div class="name">
              <strong>{place.city}</strong>
              <span class="tool-note">
                {[
                  row ? place.region !== place.city && place.region : t('yourTime'),
                  offsetText(offsetAt(place.zone, at)),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
            <div class="clock">
              <span class="time">{time(place.zone, at)}</span>
              {#if daysApart(place.zone, home, at)}
                <span class="other-day">{date(place.zone, at)}</span>
              {/if}
            </div>
            <div class="track day" aria-hidden="true" onpointerdown={point} onpointermove={point}>
              {#each work as each (each.from)}<span class="work" style={stretch(each)}
                ></span>{/each}
              {#if row || rows.length > 1}
                {#each common as each (each.from)}<span class="common" style={stretch(each)}
                  ></span>{/each}
              {/if}
              <span class="moment" style="inset-inline-start: {percent(at)}%"></span>
            </div>
            {#if row}
              <button
                type="button"
                class="tool-button quiet icon"
                aria-label={t('remove', { city: place.city })}
                onclick={() => remove(place.id)}><Icon icon={X} size={16} /></button
              >
            {/if}
            {#if change}<p class="tool-note change">{changeText(place.zone, change)}</p>{/if}
          </li>
        {/each}
      </ul>
    </div>

    <div class="legend tool-note">
      <span>
        <i class="work"></i>{t('workingHours', {
          from: hour(WORK.from / 60),
          to: hour(WORK.to / 60),
        })}
      </span>
      {#if rows.length > 1}
        {#if common.length}
          <span class="together">
            <i class="common"></i>{t('everyone')}:
            {common.map(({ from, to }) => `${time(home, from)} – ${time(home, to)}`).join(', ')}
          </span>
        {:else}
          <span>{t('nobody')}</span>
        {/if}
      {/if}
    </div>
  </div>
{/if}

<style>
  .date {
    flex: 0 1 180px;
  }
  .board {
    /* the name, the time, the day and the button that takes the city away */
    --columns: minmax(0, 200px) 148px minmax(0, 1fr) var(--control-height);
  }
  .ruler,
  li {
    display: grid;
    grid-template-columns: var(--columns);
    column-gap: var(--space-5);
    align-items: center;
  }
  .ruler {
    margin-bottom: var(--space-3);
  }
  .ruler .track {
    grid-column: 3;
    height: 44px;
  }
  .track {
    position: relative;
  }
  .tick {
    position: absolute;
    top: 0;
    color: var(--text-secondary);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  /* the thumb's middle, not its edge, is at the ends of the day */
  input {
    position: absolute;
    bottom: 0;
    inset-inline-start: -7px;
    width: calc(100% + 14px);
    cursor: pointer;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    padding-block: var(--space-4);
    border-top: 1px solid var(--border);
  }
  .name {
    display: flex;
    flex-direction: column;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  strong {
    font-size: 17px;
    font-weight: 600;
  }
  .clock {
    display: flex;
    flex-direction: column;
  }
  .time {
    font-size: 26px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.01em;
    line-height: 1.2;
    white-space: nowrap;
  }
  .other-day {
    color: var(--accent);
    font-size: 14px;
    font-weight: 500;
    line-height: 1.35;
  }
  .day {
    height: 36px;
    overflow: hidden;
    border-radius: var(--radius-8);
    background: var(--bg-hover-strong);
    cursor: pointer;
    touch-action: pan-y;
  }
  .day > span {
    position: absolute;
    top: 0;
    bottom: 0;
  }
  .work {
    background: color-mix(in srgb, var(--accent) 28%, transparent);
  }
  .common {
    background: var(--accent);
  }
  .moment {
    width: 2px;
    margin-inline-start: -1px;
    background: var(--text);
    box-shadow: 0 0 0 1px var(--surface);
  }
  .change {
    grid-column: 1 / -1;
    margin-top: var(--space-2);
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3) var(--space-6);
  }
  .legend i {
    display: inline-block;
    width: 14px;
    height: 14px;
    margin-inline-end: var(--space-3);
    border-radius: var(--radius-sm);
    vertical-align: -2px;
  }
  .together {
    color: var(--text);
  }
  @media (max-width: 760px) {
    .ruler,
    li {
      grid-template-columns: minmax(0, 1fr) auto var(--control-height);
      column-gap: var(--space-3);
    }
    .ruler .track,
    li .day {
      grid-column: 1 / -1;
    }
    li .day {
      order: 1;
      margin-top: var(--space-3);
    }
    .change {
      order: 2;
    }
    .clock {
      grid-column: 2;
      align-items: end;
      text-align: end;
    }
    .other-day {
      max-width: 150px;
    }
  }
  @media (max-width: 600px) {
    /* beside Now and Copy in every language */
    .date {
      flex: 1 1 140px;
    }
  }
</style>
