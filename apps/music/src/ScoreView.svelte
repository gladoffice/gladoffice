<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import {
    TICKS_PER_WHOLE,
    arrange,
    barBeats,
    barTicks,
    notesTracks,
    parseKey,
    staffPitch,
    timeline,
    type Issue,
  } from '@gladoffice/music-core'
  import type { Address, MusicController } from './controller.svelte'
  import { layoutFull } from './full-score'
  import { cursorX, layoutScore, tickAtX, type LaidSystem } from './layout'
  import { playbackAt, secondsAtBar, secondsAtTick, type BarRange } from './loop'
  import type { DrawnBar, DrawnStaff } from './notation'
  import { formatIssue, trackName } from './names'
  import type { Player } from './player.svelte'
  import { translate, type MusicKey, type MusicStrings } from './strings'
  import type { Params } from '@gladoffice/i18n'

  let {
    controller,
    player,
    strings,
    onChord,
    onBarMenu,
    onFill,
    onFailure,
    view,
    onReadOnly,
    bars,
    loopBars,
    onBar,
  }: {
    controller: MusicController
    player: Player
    strings: MusicStrings
    /** the chord editor for a bar's beat, opened at a point in the page */
    onChord: (section: string, bar: number, beat: number, at: { x: number; y: number }) => void
    onBarMenu: (section: string, bar: number, at: { x: number; y: number }) => void
    /** a rest clicked on the staff becomes this pitch */
    onFill: (address: Address, pitch: number) => void
    onFailure: (key: MusicKey) => void
    /** the melody score (editable) or the full score (every track, read-only) */
    view: 'melody' | 'full'
    /** a click on the read-only full score: what to tell the user */
    onReadOnly: (track?: string) => void
    /** the selected bars and the looped ones, by place in the shown score */
    bars: BarRange | null
    loopBars: BarRange | null
    /** a click on a bar (Shift: extend the selection) */
    onBar: (index: number, extend: boolean) => void
  } = $props()

  const t = (key: MusicKey, params?: Params) => translate(strings, key, params)

  let width = $state(0)
  let host: HTMLDivElement
  /** the page: systems are laid out in its content box, so none runs past its edge */
  let paper: HTMLDivElement
  const systems = $derived<LaidSystem[]>(
    width <= 0
      ? []
      : view === 'full'
        ? layoutFull(controller.doc, width)
        : layoutScore(controller.doc, width),
  )
  /** each system's first bar, by place in the score */
  const offsets = $derived.by(() => {
    let at = 0
    return systems.map((s) => {
      const first = at
      at += s.bars.length
      return first
    })
  })
  const inRange = (range: BarRange | null, index: number) =>
    !!range && index >= range.from && index <= range.to
  /** a drag along the bar-number strip selects the bars it crosses */
  let dragging = false
  /** each system's drawn bars, once drawn */
  let drawn = $state.raw<(DrawnBar[] | undefined)[]>([])
  let drawnKeys: string[] = []
  const targets: HTMLDivElement[] = $state([])
  let notation: typeof import('./notation') | undefined
  let ready = $state(false)

  $effect(() => {
    if (typeof ResizeObserver === 'undefined') {
      width = paper.clientWidth || 960
      return
    }
    const observer = new ResizeObserver(([entry]) => {
      // whole pixels, so a sub-pixel change does not lay the score out again
      width = Math.floor(entry!.contentRect.width)
    })
    observer.observe(paper)
    return () => observer.disconnect()
  })

  $effect(() => {
    let cancelled = false
    void (async () => {
      try {
        const loaded = await import('./notation')
        await loaded.loadNotationFont()
        if (cancelled) return
        notation = loaded
        ready = true
      } catch (error) {
        onFailure('scoreUnavailable')
        console.warn(error)
      }
    })()
    return () => (cancelled = true)
  })

  // Systems draw one per frame, so no long task holds the page; unchanged ones are kept.
  $effect(() => {
    const list = systems
    if (!ready) return
    let frame = 0
    let index = 0
    untrack(() => {
      drawnKeys.length = list.length
      if (drawn.length !== list.length) drawn = list.map((_, i) => drawn[i])
    })
    const next = () => {
      untrack(() => {
        while (index < list.length && drawnKeys[index] === list[index]!.key && drawn[index]) index++
        if (index >= list.length) return
        const i = index++
        const target = targets[i]
        if (!target || !notation) return
        try {
          const bars = notation.drawSystem(target, list[i]!.spec)
          drawnKeys[i] = list[i]!.key
          const copy = [...drawn]
          copy[i] = bars
          drawn = copy
        } catch (error) {
          console.warn(error)
          drawnKeys[i] = ''
        }
        frame = requestAnimationFrame(next)
      })
    }
    frame = requestAnimationFrame(next)
    return () => cancelAnimationFrame(frame)
  })

  const selectedSet = $derived.by(() => {
    void controller.revision
    return new Set(
      controller.selected().map((a) => `${a.section}:${a.bar}:${a.voice ?? 1}:${a.note}`),
    )
  })
  const issuesByBar = $derived.by(() => {
    const map = new Map<string, Issue[]>()
    for (const issue of controller.issues)
      if (issue.section && issue.bar) {
        const id = `${issue.section}:${issue.bar}`
        map.set(id, [...(map.get(id) ?? []), issue])
      }
    return map
  })

  /** The staff a y falls on: the nearest one. */
  function staffAt(bar: DrawnBar, y: number): DrawnStaff {
    let best = bar.staves[0]!
    for (const staff of bar.staves)
      if (Math.abs(y - (staff.top + staff.bottom) / 2) < Math.abs(y - (best.top + best.bottom) / 2))
        best = staff
    return best
  }
  const first = (bar: DrawnBar) => bar.staves[0]!

  function tickAt(bar: DrawnBar, x: number): number {
    const events = first(bar).events.filter((e) => e.voice === 1 && e.ticks > 0)
    for (let i = events.length - 1; i >= 0; i--) {
      const e = events[i]!
      if (x >= e.x - 4) {
        const nextX = events[i + 1]?.x ?? bar.x + bar.width
        return Math.min(
          e.start + e.ticks - 1,
          e.start + Math.floor(((x - e.x) / Math.max(1, nextX - e.x)) * e.ticks),
        )
      }
    }
    return 0
  }

  function pitchAt(staff: DrawnStaff, y: number, bar: DrawnBar): number {
    const half = (staff.bottom - staff.top) / 8
    const steps = Math.round((y - staff.top) / half)
    // the top line: F5 on the treble clef, A3 on the bass clef
    const diatonic = (staff.clef === 'bass' ? 3 * 7 + 5 : 5 * 7 + 3) - steps
    const letter = ((diatonic % 7) + 7) % 7
    return Math.max(0, Math.min(127, staffPitch(letter, Math.floor(diatonic / 7), bar.key)))
  }

  function locate(event: MouseEvent, index: number) {
    const bars = drawn[index]
    const target = targets[index]
    if (!bars || !target) return null
    const rect = target.getBoundingClientRect()
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    const bar = bars.find((b) => x >= b.x && x < b.x + b.width)
    return bar ? { bar, x, y } : null
  }

  function pointerDown(event: PointerEvent, index: number) {
    if (event.button !== 0) return
    const hit = locate(event, index)
    if (!hit) return
    const { bar, x, y } = hit
    const place = offsets[index]! + drawn[index]!.indexOf(bar)
    if (view === 'full') {
      // the full score selects bars, not notes
      const staff = staffAt(bar, y)
      onBar(place, event.shiftKey)
      host.focus()
      const track = controller.doc.tracks.find((t) => t.id === staff.track)
      onReadOnly(track?.kind === 'notes' ? undefined : (track?.id ?? 'drums'))
      return
    }
    if (y < chordTop(bar) + 22) {
      const beat = 1 + Math.floor(tickAt(bar, x) / (TICKS_PER_WHOLE / bar.timeSig[1]))
      onChord(bar.section, bar.bar, beat, { x: event.clientX, y: event.clientY })
      return
    }
    const staff = staffAt(bar, y)
    // away from every staff (between or below them): the bar itself
    const reach = (s: DrawnStaff) =>
      Math.abs(y - (s.top + s.bottom) / 2) <= (s.bottom - s.top) / 2 + 30
    if (!bar.staves.some(reach)) {
      onBar(place, event.shiftKey)
      host.focus()
      return
    }
    const candidates = staff.events.filter((e) => e.voice === 1)
    let found = candidates[0]
    for (const e of candidates) if (x >= e.x - 6) found = e
    if (!found) return
    const address = { section: bar.section, bar: bar.bar, note: found.note }
    host.focus()
    // a click on another staff edits that track; a range stays on one track
    const extend = event.shiftKey && staff.track === controller.track
    if (staff.track !== controller.track) controller.track = staff.track
    if (found.rest && !event.shiftKey) {
      controller.select(address)
      onFill(address, pitchAt(staff, y, bar))
    } else controller.select(address, extend)
  }

  function contextMenu(event: MouseEvent, index: number) {
    const hit = locate(event, index)
    if (!hit || view === 'full') return
    event.preventDefault()
    onBarMenu(hit.bar.section, hit.bar.bar, { x: event.clientX, y: event.clientY })
  }

  // the playback cursor follows the music; stopped after a seek, it stands where Play starts
  let cursor = $state<{ system: number; x: number; top: number; height: number } | null>(null)
  const arrangement = $derived(arrange(controller.doc))
  /** the cursor being dragged: its system and x, until release seeks there */
  let grab = $state<{ system: number; x: number } | null>(null)

  /** Where the cursor stands at `seconds`, or null outside the drawn bars. */
  function cursorAt(seconds: number) {
    const position = playbackAt(arrangement, seconds)
    const index = position?.index ?? -1
    const at = position?.bar
    let found: typeof cursor = null
    // the full score writes the timeline out: its n-th bar is the timeline's n-th
    let offset = 0
    if (at)
      drawn.forEach((bars, s) => {
        const count = systems[s]?.bars.length ?? 0
        const bar =
          view === 'full'
            ? index >= offset && index < offset + count
              ? bars?.[index - offset]
              : undefined
            : bars?.find((b) => b.section === at.section.id && b.bar === at.bar)
        offset += count
        if (!bar || found) return
        const top = first(bar).top
        const bottom = bar.staves.at(-1)!.bottom
        found = {
          system: s,
          x: cursorX(bar, position!.tick, bar.ticks),
          top: top - 14,
          height: bottom - top + 28,
        }
      })
    return found
  }

  $effect(() => {
    const dragged = grab
    if (dragged) {
      untrack(() => {
        if (cursor) cursor = { ...cursor, system: dragged.system, x: dragged.x }
      })
      return
    }
    if (!player.playing || player.waiting) {
      // stopped at the start shows no cursor; after a seek, or waiting to play, it shows
      const at = player.at
      void drawn
      cursor = player.playing || at > 0 ? cursorAt(at) : null
      return
    }
    let frame = 0
    const tick = () => {
      cursor = cursorAt(player.position())
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  })

  /** The time under x in a system: the bar and beat there (docs/spec/music.md, Seeking). */
  function secondsAtX(system: number, x: number): number | null {
    const bars = drawn[system]
    if (!bars?.length) return null
    // the last bar starting at or before x
    const b = bars.reduce((found, bar, i) => (x >= bar.x ? i : found), 0)
    const bar = bars[b]!
    const tick = tickAtX(bar, Math.min(x, bar.x + bar.width), bar.ticks)
    if (view === 'full') return secondsAtTick(arrangement, offsets[system]! + b, tick)
    return secondsAtBar(arrangement, bar.section, bar.bar, tick, player.position())
  }

  function grabCursor(event: PointerEvent, system: number): void {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const handle = event.currentTarget as HTMLElement
    handle.setPointerCapture?.(event.pointerId)
    const left = handle.closest('.music-system')!.getBoundingClientRect().left
    grab = { system, x: event.clientX - left }
    const move = (e: PointerEvent) => {
      if (grab) grab = { system, x: e.clientX - left }
    }
    const release = () => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', release)
      handle.removeEventListener('pointercancel', release)
      const at = grab && secondsAtX(grab.system, grab.x)
      grab = null
      if (at !== null) player.seek(at)
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', release)
    handle.addEventListener('pointercancel', release)
  }

  /** Scroll the cursor's system into view while playing. */
  let shownSystem = -1
  $effect(() => {
    const s = cursor?.system ?? -1
    if (s >= 0 && s !== shownSystem) {
      shownSystem = s
      // the cursor also shows while Play waits for sound (jsdom has no scrollIntoView)
      targets[s]?.parentElement?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
    }
  })

  /** Chord symbols sit above the staff and above the bar's highest note. */
  const chordTop = (bar: DrawnBar) =>
    Math.max(2, Math.min(first(bar).top - 34, ...first(bar).events.map((e) => e.box.y - 24)))

  const beatX = (bar: DrawnBar, beat: number) =>
    cursorX(bar, (beat - 1) * (TICKS_PER_WHOLE / bar.timeSig[1]), bar.ticks)
  /** the staff of the track being edited */
  const editing = (bar: DrawnBar) => bar.staves.find((s) => s.track === controller.track)
</script>

<!-- The application surface accepts score keyboard commands. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
  class="music-score"
  bind:this={host}
  tabindex="0"
  role="application"
  aria-label={t('scoreLabel', { title: controller.doc.meta.title })}
  title={t('keyboardShortcuts')}
>
  <div class="music-paper" bind:this={paper}>
    <h1 class="music-title">{controller.doc.meta.title}</h1>
    {#if controller.doc.meta.composer}
      <p class="music-composer">{controller.doc.meta.composer}</p>
    {/if}
    {#if view === 'melody' && !notesTracks(controller.doc).length}
      <p role="status">{t('noNotesTracks')}</p>
    {/if}
    {#each systems as system, index (index)}
      <div class="music-system" data-system={index}>
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
          class="music-system-svg"
          bind:this={targets[index]}
          onpointerdown={(event) => pointerDown(event, index)}
          oncontextmenu={(event) => contextMenu(event, index)}
        ></div>
        {#if drawn[index]}
          {#each drawn[index] as bar, b (b)}
            {@const laid = system.bars[b]}
            {#if b === 0 && bar.staves.length > 1}
              {#each bar.staves as staff, k (staff.staff)}
                {@const track = controller.doc.tracks.find((t) => t.id === staff.track)}
                {#if system.spec.staves[k]?.label !== false}
                  <span
                    class="music-staff-name"
                    class:editing={view === 'melody' && staff.track === controller.track}
                    style:left="{bar.x + 10}px"
                    style:top="{staff.top - 28}px"
                    >{track ? trackName(track, strings) : t('role_drums')}</span
                  >
                {/if}
              {/each}
            {/if}
            {#if laid?.sectionStart}
              <span class="music-section-name" style:left="{bar.x}px"
                >{laid.sectionName}{laid.repeatPass && laid.repeatPass > 1
                  ? ` ${t('repeatPass', { n: laid.repeatPass })}`
                  : ''}</span
              >
            {/if}
            {#if issuesByBar.has(`${bar.section}:${bar.bar}`)}
              <span
                class="music-issue"
                style:left="{bar.x}px"
                style:top="{first(bar).top - 6}px"
                style:width="{bar.width}px"
                style:height="{bar.staves.at(-1)!.bottom - first(bar).top + 12}px"
                title={issuesByBar
                  .get(`${bar.section}:${bar.bar}`)!
                  .map((i) => formatIssue(i, controller.doc, strings))
                  .join('\n')}
              ></span>
            {/if}
            {#each laid?.chords ?? [] as chord (chord.beat)}
              {#if view === 'full'}
                <span
                  class="music-chord"
                  style:left="{beatX(bar, chord.beat)}px"
                  style:top="{chordTop(bar)}px">{chord.symbol}</span
                >
              {:else}
                <button
                  type="button"
                  class="music-chord"
                  style:left="{beatX(bar, chord.beat)}px"
                  style:top="{chordTop(bar)}px"
                  title={t('editChord')}
                  onclick={(event) =>
                    onChord(bar.section, bar.bar, chord.beat, {
                      x: event.clientX,
                      y: event.clientY,
                    })}>{chord.symbol}</button
                >
              {/if}
            {/each}
            {@const place = offsets[index]! + b}
            {#if inRange(loopBars, place)}
              <span
                class="music-loop-band"
                style:left="{bar.x}px"
                style:top="{first(bar).top - 6}px"
                style:width="{bar.width}px"
                style:height="{bar.staves.at(-1)!.bottom - first(bar).top + 12}px"
              ></span>
            {/if}
            {#if inRange(bars, place)}
              <span
                class="music-bar-selected"
                style:left="{bar.x}px"
                style:top="{first(bar).top - 6}px"
                style:width="{bar.width}px"
                style:height="{bar.staves.at(-1)!.bottom - first(bar).top + 12}px"
              ></span>
            {/if}
            <button
              type="button"
              class="music-bar-number"
              class:selected={inRange(bars, place)}
              class:looped={inRange(loopBars, place)}
              style:left="{bar.x}px"
              style:width="{bar.width}px"
              aria-label={t('barN', { n: place + 1 })}
              aria-pressed={inRange(bars, place)}
              onclick={(event) => {
                if (event.detail !== 0) return
                onBar(place, event.shiftKey)
                host.focus()
              }}
              onpointerdown={(event) => {
                if (event.button !== 0) return
                event.preventDefault()
                dragging = true
                onBar(place, event.shiftKey)
                host.focus()
              }}
              onpointerenter={(event) => {
                if (dragging && event.buttons & 1) onBar(place, true)
              }}>{place + 1}</button
            >
            {@const staff = view === 'melody' ? editing(bar) : undefined}
            {#each staff?.events ?? [] as e (`${e.voice}:${e.note}`)}
              {#if staff && selectedSet.has(`${bar.section}:${bar.bar}:${e.voice}:${e.note}`)}
                <span
                  class="music-selected"
                  style:left="{e.box.x - 3}px"
                  style:top="{Math.min(e.box.y, staff.top) - 3}px"
                  style:width="{e.box.w + 6}px"
                  style:height="{Math.max(e.box.y + e.box.h, staff.bottom) -
                    Math.min(e.box.y, staff.top) +
                    6}px"
                ></span>
              {/if}
            {/each}
          {/each}
        {/if}
        {#if cursor?.system === index}
          <span
            class="music-cursor"
            style:left="{cursor.x}px"
            style:top="{cursor.top}px"
            style:height="{cursor.height}px"
          ></span>
          <!-- dragging the cursor seeks; the transport's slider is the keyboard way -->
          <span
            class="music-cursor-handle"
            class:grabbed={!!grab}
            aria-hidden="true"
            style:left="{cursor.x}px"
            style:top="{cursor.top}px"
            style:height="{cursor.height}px"
            onpointerdown={(event) => grabCursor(event, index)}
          ></span>
        {/if}
      </div>
    {/each}
    {#if !ready}
      <p class="music-loading">{t('loadingScore')}</p>
    {/if}
  </div>
</div>

<svelte:window onpointerup={() => (dragging = false)} />
