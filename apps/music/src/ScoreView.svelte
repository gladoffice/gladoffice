<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { tick, untrack, type Snippet } from 'svelte'
  import {
    TICKS_PER_QUARTER,
    TICKS_PER_WHOLE,
    arrange,
    diatonicStep,
    notesTracks,
    pitchName,
    rests,
    staffPitch,
    timeVoice,
    type ChordSlot,
    type Duration,
    type Issue,
    type VoiceNo,
  } from '@gladoffice/music-core'
  import { sameAddress, type Address, type MusicController } from './controller.svelte'
  import { restClickWrites, voiceView } from './entry'
  import { drumPitch } from './staff-events'
  import { layoutScore } from './full-score'
  import { COARSE_HEADER, cursorX, lowerStaves, tickAtX, type LaidSystem } from './layout'
  import { displayBars, playbackAt, secondsAtBar, type BarRange } from './loop'
  import type { DrawnBar, DrawnEvent, DrawnStaff } from './notation'
  import { formatIssue, trackName } from './names'
  import type { Player } from './player.svelte'
  import { translate, type MusicKey, type MusicStrings } from './strings'
  import { fitOverlay } from './overlay'
  import { lyricFieldAt, type LyricField } from './lyrics'
  import type { Params } from '@gladoffice/i18n'
  import { scrollIntoViewGently } from '@gladoffice/ui/scroll-into-view'
  import { PAGE_MAX, ZOOM_MAX, ZOOM_MIN, fitZoom, layoutWidth, zoomStep, zoomTo } from './zoom'

  let {
    controller,
    player,
    strings,
    onChord,
    onBarMenu,
    onWrite,
    onChordNote,
    onMove,
    voice,
    onVoice,
    inputDur,
    onFailure,
    accompaniment,
    showTempo = false,
    previewChords = null,
    onAccompaniment,
    bars,
    loopBars,
    onBar,
    onClear,
    onRename = () => {},
    lyricField = null,
    lyricInput,
    zoom = $bindable(1),
    fitted = $bindable(true),
  }: {
    controller: MusicController
    player: Player
    strings: MusicStrings
    /** the chord editor for a bar's beat, opened at a point in the page */
    onChord: (section: string, bar: number, beat: number, at: { x: number; y: number }) => void
    onBarMenu: (section: string, bar: number, at: { x: number; y: number }) => void
    /** a click at a rest writes a note of the input value at this pitch */
    onWrite: (address: Address, pitch: number) => void
    /** a click above or below the selected note (a long press on touch) adds a chord note */
    onChordNote: (address: Address, pitch: number) => void
    /** a note dragged up or down by diatonic steps; `pitch`: that note of the chord only */
    onMove: (address: Address, steps: number, pitch?: number) => void
    /** the voice being edited, and a note of another voice picked */
    voice: VoiceNo
    onVoice: (voice: VoiceNo) => void
    /** the palette's input value, drawn by the ghost note */
    inputDur: Duration
    onFailure: (key: MusicKey) => void
    /** whether the accompaniment (auto tracks) is drawn */
    accompaniment: boolean
    /** whether the opening tempo mark is drawn (off by default: tempo lives in the transport) */
    showTempo?: boolean
    /** suggested chords shown in colour instead of the bars' own, by `section:bar` */
    previewChords?: Map<string, ChordSlot[]> | null
    /** a click on an accompaniment note: its track ("drums" for the kit) */
    onAccompaniment: (track: string) => void
    /** the selected bars and the looped ones, by place in the shown score */
    bars: BarRange | null
    loopBars: BarRange | null
    /** a click on a bar (Shift: extend the selection; `toggle`: a selected bar clears) */
    onBar: (index: number, extend: boolean, toggle?: boolean) => void
    /** a press on an empty part of the page clears the selection */
    onClear: () => void
    /** the title edited in place: the new title, never blank (Song settings, The title in place) */
    onRename?: (title: string) => void
    /** the open lyrics field, drawn by `lyricInput` under its note (Lyrics entry) */
    lyricField?: LyricField | null
    lyricInput?: Snippet<[{ x: number; y: number; size: number }]>
    /** the score's zoom (docs/spec/music.md, Zoom and system spacing): view state only */
    zoom?: number
    /** Fit width & height holds: the zoom follows the tallest system and the view */
    fitted?: boolean
  } = $props()

  const t = (key: MusicKey, params?: Params) => translate(strings, key, params)

  /** the title's field, open after a double click on the title */
  let renaming = $state(false)
  /** Enter or leaving the field sets a non-blank title; Escape keeps the old one. */
  function endRename(field: HTMLInputElement, keep: boolean): void {
    if (!renaming) return
    renaming = false
    const title = field.value.trim()
    if (!keep && title && title !== controller.doc.meta.title) onRename(title)
    host.focus({ preventScroll: true })
  }
  /** the field opens focused with its text selected */
  const focusField = (field: HTMLInputElement) => {
    field.focus()
    field.select()
  }

  /** the score area's content box, unzoomed */
  let area = $state({ width: 0, height: 0 })
  let host: HTMLDivElement
  /** the page: systems are laid out for its width divided by the zoom, so none runs past it */
  const width = $derived(area.width > 0 ? layoutWidth(area.width, zoom) : 0)
  /** a touch screen: the bar-number strip is taller (music.css, pointer: coarse) */
  let coarse = $state(false)
  $effect(() => {
    if (typeof matchMedia !== 'function') return
    const query = matchMedia('(pointer: coarse)')
    const update = () => (coarse = query.matches)
    update()
    query.addEventListener?.('change', update)
    return () => query.removeEventListener?.('change', update)
  })
  const systems = $derived<LaidSystem[]>(
    width <= 0
      ? []
      : layoutScore(controller.doc, width, accompaniment, showTempo).map((system) =>
          lowerStaves(system, coarse ? COARSE_HEADER : 0),
        ),
  )
  /** whether a staff belongs to a notes track (the others are accompaniment) */
  const isNotes = (track: string) =>
    controller.doc.tracks.some((t) => t.id === track && t.kind === 'notes')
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
      area = { width: host.clientWidth || 960, height: host.clientHeight }
      return
    }
    const observer = new ResizeObserver(([entry]) => {
      // whole pixels, so a sub-pixel change does not lay the score out again
      area = {
        width: Math.floor(entry!.contentRect.width),
        height: Math.floor(entry!.contentRect.height || 0),
      }
    })
    observer.observe(host)
    return () => observer.disconnect()
  })

  /**
   * Fit width & height holds while the view resizes and the score changes. Within one
   * state of the score and the view the fit only shrinks, so a relayout at the new zoom
   * cannot swing it back and forth.
   */
  const tallest = $derived(Math.max(0, ...systems.map((s) => s.spec.height ?? 0)))
  let fitFor = ''
  $effect(() => {
    if (!fitted) {
      fitFor = ''
      return
    }
    const target = fitZoom(tallest, area.height)
    const state = `${controller.revision}:${area.width}x${area.height}:${accompaniment}:${showTempo}`
    untrack(() => {
      if (state !== fitFor) {
        fitFor = state
        if (target !== zoom) setZoom(target, true)
      } else if (target < zoom) setZoom(target, true)
    })
  })

  /** where a zoom by wheel or pinch is centred, in client coordinates */
  let zoomOrigin: { x: number; y: number } | null = null
  function setZoom(next: number, fit = false, origin: typeof zoomOrigin = null): void {
    if (!fit) fitted = false
    if (next === zoom) return
    zoomOrigin = origin
    zoom = next
  }
  /** A point in a drawn system's own coordinates: the page is zoomed (CSS `zoom`). */
  function local(event: { clientX: number; clientY: number }, element: Element) {
    const rect = element.getBoundingClientRect()
    return { x: (event.clientX - rect.left) / zoom, y: (event.clientY - rect.top) / zoom }
  }

  /**
   * A zoom keeps the place (docs/spec/music.md, Zoom and system spacing): the selected
   * note, else the point under the pointer or between the fingers, else the top of the
   * view. Before the page changes, the bar there and the point's share of its system's
   * height are noted; once laid out again, the score scrolls them back under the point.
   */
  let shownZoom = untrack(() => zoom)
  $effect.pre(() => {
    const next = zoom
    untrack(() => {
      if (next === shownZoom || !host) return
      shownZoom = next
      const place = placeAt()
      zoomOrigin = null
      if (place) void tick().then(() => keepPlace(place))
    })
  })
  function placeAt() {
    const view = host.getBoundingClientRect()
    const focus = host.querySelector('.music-selected.focus')?.getBoundingClientRect()
    const point =
      focus && focus.bottom > view.top && focus.top < view.bottom
        ? { x: focus.left + focus.width / 2, y: focus.top + focus.height / 2 }
        : zoomOrigin
    if (!point && host.scrollTop <= 0) return null
    const at = point ?? { x: view.left, y: view.top }
    const system = [...host.querySelectorAll<HTMLElement>('.music-system')].find(
      (el) => el.getBoundingClientRect().bottom >= at.y,
    )
    if (!system) return null
    const rect = system.getBoundingClientRect()
    const numbers = [...system.querySelectorAll<HTMLElement>('.music-bar-number')]
    const bar =
      numbers.find((b) => b.getBoundingClientRect().right > at.x) ?? numbers.at(-1) ?? null
    const first = offsets[Number(system.dataset.system)] ?? 0
    return {
      bar: bar ? Number(bar.dataset.key) : first,
      share: rect.height ? (at.y - rect.top) / rect.height : 0,
      y: at.y,
    }
  }
  function keepPlace(place: { bar: number; share: number; y: number }): void {
    const index = offsets.filter((first) => first <= place.bar).length - 1
    const system = host.querySelector(`.music-system[data-system="${Math.max(0, index)}"]`)
    if (!system) return
    const rect = system.getBoundingClientRect()
    host.scrollTop += rect.top + place.share * rect.height - place.y
  }

  // Ctrl/⌘+wheel zooms in steps, a trackpad pinch smoothly; two fingers pinch on touch
  $effect(() => {
    // the shared wheel classifier loads on the first Ctrl+wheel, not with the editor
    let wheel: { feed: (event: WheelEvent, now: number) => string | null } | undefined
    let loading = false
    /** a trackpad pinch's zoom before rounding, so small steps add up */
    let exact = untrack(() => zoom)
    const onWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return
      event.preventDefault()
      if (!wheel && !loading) {
        loading = true
        void import('@gladoffice/ui/wheel-zoom').then(
          (m) => (wheel = m.createZoomWheelClassifier()),
        )
      }
      // until it is there, a wheel event is one step
      const intent = wheel
        ? wheel.feed(event, event.timeStamp)
        : event.deltaY < 0
          ? 'zoom-in'
          : 'zoom-out'
      if (!intent) return
      const at = { x: event.clientX, y: event.clientY }
      if (intent === 'pinch') {
        if (Math.abs(exact - zoom) >= 0.01) exact = zoom
        exact = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, exact * Math.exp(-event.deltaY * 0.01)))
        setZoom(zoomTo(exact), false, at)
      } else setZoom(zoomStep(zoom, intent === 'zoom-in' ? 1 : -1), false, at)
    }
    const touches = new Map<number, { x: number; y: number }>()
    const spread = () => {
      const [a, b] = [...touches.values()]
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
    }
    const down = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') return
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY })
      if (touches.size === 2) {
        // a second finger: no note is written or dragged, the score zooms
        pointerCancel()
        pinch = { spread: spread(), zoom }
      }
    }
    const move = (event: PointerEvent) => {
      if (!touches.has(event.pointerId)) return
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY })
      if (!pinch || touches.size < 2 || !pinch.spread) return
      const [a, b] = [...touches.values()]
      setZoom(zoomTo((pinch.zoom * spread()) / pinch.spread), false, {
        x: (a!.x + b!.x) / 2,
        y: (a!.y + b!.y) / 2,
      })
    }
    const up = (event: PointerEvent) => {
      touches.delete(event.pointerId)
      if (touches.size < 2) pinch = null
    }
    // a zoom draws the systems again, so a finger's own target may leave the page: its
    // moves are followed on the window, and the page does not scroll while two pinch
    const hold = (event: TouchEvent) => {
      if (pinch) event.preventDefault()
    }
    host.addEventListener('wheel', onWheel, { passive: false })
    host.addEventListener('pointerdown', down)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    window.addEventListener('touchmove', hold, { passive: false })
    return () => {
      host.removeEventListener('wheel', onWheel)
      host.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      window.removeEventListener('touchmove', hold)
    }
  })
  /** two fingers on the score: their spread and the zoom when they landed */
  let pinch: { spread: number; zoom: number } | null = null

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
  /** the selection's focus event, as `selectedSet` names it */
  const focusKey = $derived.by(() => {
    const f = controller.selection?.focus
    return f ? `${f.section}:${f.bar}:${f.voice ?? 1}:${f.note}` : ''
  })
  /**
   * The view follows the selection (docs/spec/music.md, Keyboard): a new focus event or
   * bar selection scrolls just enough to show it, once it is drawn.
   */
  let shownSelection = ''
  $effect(() => {
    const key = focusKey || (bars ? `bars:${bars.from}` : '')
    void drawn
    if (!key) shownSelection = ''
    if (!key || key === shownSelection) return
    const node = host?.querySelector(focusKey ? '.music-selected.focus' : '.music-bar-selected')
    if (!node) return
    shownSelection = key
    scrollIntoViewGently(node, { block: 'nearest', inline: 'nearest' })
  })
  /**
   * The chord symbols and the bar numbers are one tab stop each (a roving tabindex):
   * the last one focused, else the first selected bar, else the first.
   */
  const ROVING = ['.music-bar-number', '.music-chord'] as const
  const lastFocused: Record<string, string | undefined> = {}
  function updateStops(): void {
    if (!host) return
    for (const selector of ROVING) {
      const items = [...host.querySelectorAll<HTMLElement>(selector)]
      const stop =
        items.find((el) => el.dataset.key === lastFocused[selector]) ??
        items.find((el) => el.getAttribute('aria-pressed') === 'true') ??
        items[0]
      for (const el of items) el.tabIndex = el === stop ? 0 : -1
    }
  }
  $effect(() => {
    void drawn
    void bars
    void previewChords
    void controller.revision
    updateStops()
  })
  /** Arrows, Home and End move along a roving group. */
  function rove(event: KeyboardEvent, selector: (typeof ROVING)[number]): void {
    const items = [...host.querySelectorAll<HTMLElement>(selector)]
    const at = items.indexOf(event.currentTarget as HTMLElement)
    const moves: Record<string, number> = {
      ArrowRight: at + 1,
      ArrowDown: at + 1,
      ArrowLeft: at - 1,
      ArrowUp: at - 1,
      Home: 0,
      End: items.length - 1,
    }
    const to = moves[event.key]
    if (to === undefined || event.altKey || event.ctrlKey || event.metaKey) return
    event.preventDefault()
    items[Math.max(0, Math.min(items.length - 1, to))]?.focus()
  }
  function roved(event: FocusEvent, selector: (typeof ROVING)[number]): void {
    lastFocused[selector] = (event.currentTarget as HTMLElement).dataset.key
    updateStops()
  }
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
    return Math.min(bar.ticks - 1, Math.max(0, Math.floor(tickAtX(bar, x, bar.ticks))))
  }

  /** Half a staff space: one line or space of pitch. */
  const halfSpace = (staff: DrawnStaff) => (staff.bottom - staff.top) / 8
  /** Staff steps from the top line at a y, kept within four ledger lines. */
  const stepAt = (staff: DrawnStaff, y: number) =>
    Math.max(-9, Math.min(17, Math.round((y - staff.top) / halfSpace(staff))))

  function pitchAt(staff: DrawnStaff, y: number, bar: DrawnBar): number {
    if (staff.clef === 'percussion') {
      const preset = controller.doc.tracks.find((t) => t.id === staff.track)?.instrument.preset
      return preset ? drumPitch(preset) : 38
    }
    const steps = stepAt(staff, y)
    // the top line: F5 on the treble clef, A3 on the bass clef
    const diatonic = (staff.clef === 'bass' ? 3 * 7 + 5 : 5 * 7 + 3) - steps
    const letter = ((diatonic % 7) + 7) % 7
    return Math.max(0, Math.min(127, staffPitch(letter, Math.floor(diatonic / 7), bar.key)))
  }

  /** One event of the edited voice on a staff: a drawn one, or a rest of a voice not written yet. */
  interface Slot {
    address: Address
    start: number
    ticks: number
    rest: boolean
    drawn?: DrawnEvent
  }
  function slots(bar: DrawnBar, staff: DrawnStaff, v: VoiceNo): Slot[] {
    const extra = v !== 1 ? { voice: v } : {}
    const address = (note: number) => ({ section: bar.section, bar: bar.bar, note, ...extra })
    const own = staff.events.filter((e) => e.voice === v && e.ticks > 0)
    if (own.length)
      return own.map((e) => ({
        address: address(e.note),
        start: e.start,
        ticks: e.ticks,
        rest: e.rest,
        drawn: e,
      }))
    // a voice not written in this bar is a full-bar rest to write into
    return timeVoice(rests(bar.ticks)).map((t) => ({
      address: address(t.index + 1),
      start: t.start,
      ticks: t.ticks,
      rest: true,
    }))
  }
  function slotAt(bar: DrawnBar, staff: DrawnStaff, x: number): Slot | undefined {
    const tick = tickAt(bar, x)
    let found: Slot | undefined
    for (const slot of slots(bar, staff, voice)) if (slot.start <= tick) found = slot
    return found
  }

  /**
   * A written note under the point, in any voice of the staff: a notehead (`one` is that
   * head's pitch, for a chord's single note) or, with `stem`, its stem (the whole chord).
   */
  function headAt(bar: DrawnBar, staff: DrawnStaff, x: number, y: number) {
    const reach = halfSpace(staff) * 1.4
    const found = (e: DrawnEvent, head: number, stem: boolean) => {
      const address: Address = {
        section: bar.section,
        bar: bar.bar,
        note: e.note,
        ...(e.voice !== 1 ? { voice: e.voice } : {}),
      }
      const event = voiceView(controller.doc, staff.track, bar.section, bar.bar, e.voice)?.events[
        e.note - 1
      ]
      if (!event || event.pitch === null) return undefined
      // the heads come in the order of the ascending pitches (DrawnEvent.heads)
      const pitches = [event.pitch, ...(event.chord ?? [])].sort((a, b) => a - b)
      const chord = pitches.length > 1 && staff.clef !== 'percussion'
      const one = chord ? (pitches[e.heads.indexOf(head)] ?? event.pitch) : event.pitch
      return { address, drawn: e, pitch: event.pitch, one, chord, stem, head, dur: event.dur }
    }
    for (const e of staff.events) {
      if (e.rest || !e.ticks || x < e.box.x - 4 || x > e.box.x + e.box.w + 4) continue
      // the nearest head: a second's heads are a half space apart
      const head = e.heads.reduce<number | undefined>(
        (best, h) =>
          Math.abs(h - y) <= reach && (best === undefined || Math.abs(h - y) < Math.abs(best - y))
            ? h
            : best,
        undefined,
      )
      const hit = head !== undefined && found(e, head, false)
      if (hit) return hit
    }
    // a stem: a few pixels either side of it, between its ends
    for (const e of staff.events) {
      const stem = e.stem
      if (e.rest || !e.ticks || !stem || !e.heads.length) continue
      if (Math.abs(x - stem.x) > 4 || y < stem.top - 2 || y > stem.bottom + 2) continue
      const head = e.heads.reduce((a, b) => (Math.abs(b - y) < Math.abs(a - y) ? b : a))
      const hit = found(e, head, true)
      if (hit) return hit
    }
    return undefined
  }

  function locate(event: MouseEvent, index: number) {
    const bars = drawn[index]
    const target = targets[index]
    if (!bars || !target) return null
    const { x, y } = local(event, target)
    const bar = bars.find((b) => x >= b.x && x < b.x + b.width)
    return bar ? { bar, x, y } : null
  }

  /** The translucent note under the pointer: where a click writes, or a dragged note goes. */
  let ghost = $state<{
    system: number
    x: number
    top: number
    half: number
    step: number
    label: string
    dur: Duration
  } | null>(null)
  /** The rubber band of a mouse drag over the staff, in its system's coordinates. */
  let band = $state<{ system: number; x0: number; y0: number; x1: number; y1: number } | null>(null)
  let hoverHead = $state(false)

  interface Press {
    index: number
    bar: DrawnBar
    staff: DrawnStaff
    x0: number
    y0: number
    touch: boolean
    shift: boolean
    head?: NonNullable<ReturnType<typeof headAt>>
    /** a drag moves the whole chord: its stem was pressed, or the chord was selected */
    whole?: boolean
    slot?: Slot
    /** a press above the staff: the chord editor at this beat on a click */
    chord?: { beat: number; at: { x: number; y: number } }
    mode: 'click' | 'drag' | 'band' | 'done'
    timer?: ReturnType<typeof setTimeout>
    /** the pointer that pressed, and the element that captured it */
    pointer: number
    captured: Element
  }
  let press: Press | null = null

  /** Input mode: a single rest is selected, so a click at a rest writes there. */
  function restSelected(): boolean {
    const selection = controller.selection
    return (
      !!selection &&
      sameAddress(selection.anchor, selection.focus) &&
      controller.event(selection.focus)?.pitch === null
    )
  }

  /** The ghost's x for a slot: where the note starts on the bar's time grid. */
  const slotX = (bar: DrawnBar, slot: Slot) =>
    slot.drawn && !slot.rest ? slot.drawn.x : cursorX(bar, slot.start, bar.ticks)

  function showGhost(
    index: number,
    bar: DrawnBar,
    staff: DrawnStaff,
    x: number,
    step: number,
    pitch: number,
    dur: Duration,
  ) {
    ghost = {
      system: index,
      x,
      top: staff.top,
      half: halfSpace(staff),
      step,
      label: pitchName(pitch, bar.key),
      dur,
    }
  }

  /** Mouse hover: a ghost at a rest of the edited voice, or beside the selected note. */
  function hover(event: PointerEvent, index: number) {
    const hit = locate(event, index)
    ghost = null
    hoverHead = false
    if (!hit) return
    const { bar, x, y } = hit
    if (y < chordTop(bar) + 22) return
    const staff = staffAt(bar, y)
    if (
      !isNotes(staff.track) ||
      staff.clef === 'percussion' ||
      Math.abs(y - (staff.top + staff.bottom) / 2) > 90
    )
      return
    if (headAt(bar, staff, x, y)) {
      hoverHead = true
      return
    }
    const slot = slotAt(bar, staff, x)
    if (!slot) return
    const focus = controller.selection?.focus
    const chordTarget =
      !slot.rest &&
      staff.track === controller.track &&
      !!focus &&
      sameAddress(focus, slot.address) &&
      sameAddress(controller.selection!.anchor, focus)
    if (slot.rest ? staff.track !== controller.track || !restSelected() : !chordTarget) return
    const dur = chordTarget ? (controller.event(slot.address)?.dur ?? inputDur) : inputDur
    showGhost(index, bar, staff, slotX(bar, slot), stepAt(staff, y), pitchAt(staff, y, bar), dur)
  }

  /** The selection is this whole event (no single chord note). */
  function wholeSelected(address: Address): boolean {
    const selection = controller.selection
    return (
      !!selection &&
      selection.pitch === undefined &&
      sameAddress(selection.anchor, address) &&
      sameAddress(selection.focus, address)
    )
  }

  function pointerDown(event: PointerEvent, index: number) {
    if (event.button !== 0) return
    // a finger landing while two pinch writes, adds and drags nothing (Zoom: Wheel and pinch)
    if (pinch && event.pointerType === 'touch') return
    const hit = locate(event, index)
    if (!hit) {
      // beside the bars: an empty part of the page
      onClear()
      host.focus()
      return
    }
    const { bar, x, y } = hit
    const place = offsets[index]! + drawn[index]!.indexOf(bar)
    const staff = staffAt(bar, y)
    if (y < chordTop(bar) + 22) {
      // above the staff: a click opens the chord editor, a drag draws a rubber band
      const beat = 1 + Math.floor(tickAt(bar, x) / (TICKS_PER_WHOLE / bar.timeSig[1]))
      press = {
        index,
        bar,
        staff,
        x0: x,
        y0: y,
        touch: event.pointerType === 'touch',
        shift: event.shiftKey,
        chord: { beat, at: { x: event.clientX, y: event.clientY } },
        mode: 'click',
        pointer: event.pointerId,
        captured: event.currentTarget as Element,
      }
      ;(event.currentTarget as Element).setPointerCapture?.(event.pointerId)
      return
    }
    // away from every staff (between or below them): the bar itself
    const reach = (s: DrawnStaff) =>
      Math.abs(y - (s.top + s.bottom) / 2) <= (s.bottom - s.top) / 2 + 30
    if (!bar.staves.some(reach)) {
      onBar(place, event.shiftKey)
      host.focus()
      return
    }
    host.focus()
    if (!isNotes(staff.track)) {
      // accompaniment comes from the chords and patterns: its bar, and a hint
      onBar(place, event.shiftKey, false)
      onAccompaniment(staff.track)
      return
    }
    const head = headAt(bar, staff, x, y)
    press = {
      index,
      bar,
      staff,
      x0: x,
      y0: y,
      touch: event.pointerType === 'touch',
      shift: event.shiftKey,
      head,
      whole:
        !!head &&
        (head.stem ||
          !head.chord ||
          (staff.track === controller.track && wholeSelected(head.address))),
      slot: head ? undefined : slotAt(bar, staff, x),
      mode: 'click',
      pointer: event.pointerId,
      captured: event.currentTarget as Element,
    }
    if (head) event.preventDefault()
    ;(event.currentTarget as Element).setPointerCapture?.(event.pointerId)
    if (press.touch) {
      const pressed = press
      pressed.timer = setTimeout(() => longPress(pressed), 500)
    }
  }

  /** Touch: a long press at a note's column adds a chord note at that pitch. */
  function longPress(p: Press) {
    if (pinch || press !== p || p.mode !== 'click') return
    const slot = p.slot ?? (p.head && { address: p.head.address, rest: false })
    if (!slot || slot.rest) return
    p.mode = 'done'
    if (p.staff.track !== controller.track) controller.track = p.staff.track
    controller.select(slot.address)
    onChordNote(slot.address, pitchAt(p.staff, p.y0, p.bar))
  }

  function pointerMove(event: PointerEvent, index: number) {
    if (!press) {
      if (event.pointerType !== 'touch') hover(event, index)
      return
    }
    const p = press
    // another finger (the second of a pinch) moves no note
    if (p.pointer !== event.pointerId || p.mode === 'done') return
    const target = targets[p.index]
    if (!target) return
    const { x, y } = local(event, target)
    const dx = x - p.x0
    const dy = y - p.y0
    if (p.head && (p.mode === 'drag' || Math.abs(dy) > 4)) {
      p.mode = 'drag'
      clearTimeout(p.timer)
      const half = halfSpace(p.staff)
      const delta = Math.round(dy / half)
      const step0 = Math.round((p.head.head - p.staff.top) / half)
      showGhost(
        p.index,
        p.bar,
        p.staff,
        p.head.drawn.x,
        step0 + delta,
        diatonicStep(p.head.one, -delta, p.bar.key),
        p.head.dur,
      )
      return
    }
    if (Math.hypot(dx, dy) > (p.touch ? 8 : 6)) {
      clearTimeout(p.timer)
      if (p.touch) {
        // a touch that moves scrolls the page
        p.mode = 'done'
        return
      }
      p.mode = 'band'
      ghost = null
      band = { system: p.index, x0: p.x0, y0: p.y0, x1: x, y1: y }
    }
  }

  /** The notes of one voice of the band's staff that the band touches become the selection. */
  function selectBand(p: Press, b: NonNullable<typeof band>) {
    const left = Math.min(b.x0, b.x1),
      right = Math.max(b.x0, b.x1),
      top = Math.min(b.y0, b.y1),
      bottom = Math.max(b.y0, b.y1)
    const found: Address[] = []
    let v: VoiceNo | undefined
    for (const bar of drawn[p.index] ?? []) {
      const staff = bar.staves.find((s) => s.staff === p.staff.staff)
      for (const e of staff?.events ?? []) {
        if (!e.ticks) continue
        const { x, y, w, h } = e.box
        if (x > right || x + w < left || y > bottom || y + h < top) continue
        v ??= e.voice
        if (e.voice !== v) continue
        found.push({
          section: bar.section,
          bar: bar.bar,
          note: e.note,
          ...(e.voice !== 1 ? { voice: e.voice } : {}),
        })
      }
    }
    if (!found.length || !v) return
    if (p.staff.track !== controller.track) controller.track = p.staff.track
    if (v !== voice) onVoice(v)
    controller.select(found[0]!)
    controller.select(found.at(-1)!, true)
  }

  function pointerUp(event: PointerEvent) {
    const p = press
    if (!p || p.pointer !== event.pointerId) return
    press = null
    clearTimeout(p.timer)
    if (p.mode === 'done') return
    if (p.mode === 'band') {
      if (band) selectBand(p, band)
      band = null
      return
    }
    if (p.chord) {
      onChord(p.bar.section, p.bar.bar, p.chord.beat, p.chord.at)
      return
    }
    const target = targets[p.index]
    const y = target ? local(event, target).y : p.y0
    if (p.mode === 'drag' && p.head) {
      ghost = null
      const steps = -Math.round((y - p.y0) / halfSpace(p.staff))
      if (p.staff.track !== controller.track) controller.track = p.staff.track
      // a chord's head moves that note alone; its stem (or the selected chord) all of it
      const one = p.whole ? undefined : p.head.one
      if (steps) onMove(p.head.address, steps, one)
      else controller.select(p.head.address, false, one)
      return
    }
    // a click on another staff edits that track; a range stays on one track
    const extend = p.shift && p.staff.track === controller.track
    const trackChanged = p.staff.track !== controller.track
    if (trackChanged) controller.track = p.staff.track
    if (p.head) {
      const h = p.head
      const v = h.address.voice ?? 1
      if (v !== voice) onVoice(v)
      // a notehead of a chord selects that note, its stem the chord (Single notes in chords)
      if (extend || h.stem || !h.chord) controller.select(h.address, extend)
      else if (
        p.touch &&
        !trackChanged &&
        controller.selection?.pitch === h.one &&
        sameAddress(controller.selection.focus, h.address) &&
        sameAddress(controller.selection.anchor, h.address)
      )
        // touch: a second tap on the same head widens to the whole chord
        controller.select(h.address)
      else controller.select(h.address, false, h.one)
      return
    }
    const slot = p.slot
    if (!slot) return
    if (p.shift) controller.select(slot.address, extend)
    else if (slot.rest) {
      // the first click picks the rest (input mode); with a rest picked, a click writes; on
      // touch only a second tap on the picked rest (Click to write)
      const picked = restSelected()
      const write = restClickWrites({
        touch: p.touch,
        restSelected: picked,
        sameRest: picked && sameAddress(controller.selection!.focus, slot.address),
        trackChanged,
      })
      controller.select(slot.address)
      if (write) onWrite(slot.address, pitchAt(p.staff, p.y0, p.bar))
      ghost = null
    } else {
      const selected = controller.selection
      if (
        selected &&
        sameAddress(selected.focus, slot.address) &&
        sameAddress(selected.anchor, slot.address)
      )
        onChordNote(slot.address, pitchAt(p.staff, p.y0, p.bar))
      else controller.select(slot.address)
    }
  }

  function pointerCancel() {
    if (press) {
      clearTimeout(press.timer)
      const { captured, pointer } = press
      if (captured.hasPointerCapture?.(pointer)) captured.releasePointerCapture(pointer)
    }
    press = null
    band = null
    ghost = null
  }

  // an edit or a new selection (keys too) leaves no stale ghost behind
  $effect(() => {
    void controller.revision
    void controller.selection
    untrack(() => {
      if (!press) ghost = null
    })
  })

  // a note being dragged on a touch screen does not scroll the page
  $effect(() => {
    const stop = (event: TouchEvent) => {
      if (press?.head && press.mode !== 'done') event.preventDefault()
    }
    host.addEventListener('touchmove', stop, { passive: false })
    return () => host.removeEventListener('touchmove', stop)
  })

  /** The selected events of a staff that are not drawn (a voice not written in the bar yet). */
  function undrawnSelected(bar: DrawnBar, staff: DrawnStaff): Slot[] {
    const v = controller.selection?.focus.voice ?? 1
    if (staff.events.some((e) => e.voice === v)) return []
    return slots(bar, staff, v).filter((slot) =>
      selectedSet.has(`${bar.section}:${bar.bar}:${v}:${slot.address.note}`),
    )
  }

  function contextMenu(event: MouseEvent, index: number) {
    const hit = locate(event, index)
    if (!hit) return
    event.preventDefault()
    onBarMenu(hit.bar.section, hit.bar.bar, { x: event.clientX, y: event.clientY })
  }

  // The cursor follows the music and stays visible where Play will resume.
  let cursor = $state<{ system: number; x: number; top: number; height: number } | null>(null)
  const arrangement = $derived(arrange(controller.doc))
  /** the cursor being dragged: its system and x, until release seeks there */
  let grab = $state<{ system: number; x: number; pointer: { x: number; y: number } } | null>(null)
  const writtenBars = $derived(displayBars(controller.doc))
  const destination = $derived.by(() => {
    const seconds = grab && secondsAtX(grab.system, grab.x)
    if (seconds === null) return null
    const at = player.clampPosition(seconds)
    const position = playbackAt(arrangement, at)
    if (!position) return null
    const tick = Math.min(position.tick + 1e-6, position.bar.beats * TICKS_PER_QUARTER - 1e-6)
    return {
      at,
      bar:
        writtenBars.findIndex(
          (b) => b.section === position.bar.section.id && b.bar === position.bar.bar,
        ) + 1,
      beat: Math.floor(tick / (TICKS_PER_WHOLE / position.bar.timeSig[1])) + 1,
    }
  })

  /** Where the cursor stands at `seconds`, or null outside the drawn bars. */
  function cursorAt(seconds: number) {
    const position = playbackAt(arrangement, seconds)
    const at = position?.bar
    let found: typeof cursor = null
    // repeats are written once: the cursor stands on the written bar of the current pass
    if (at)
      drawn.forEach((bars, s) => {
        const bar = bars?.find((b) => b.section === at.section.id && b.bar === at.bar)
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
      const at = player.at
      void drawn
      cursor = player.cursorVisible ? cursorAt(at) : null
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
    return secondsAtBar(arrangement, bar.section, bar.bar, tick, player.position())
  }

  function grabCursor(event: PointerEvent, system: number): void {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const handle = event.currentTarget as HTMLElement
    handle.setPointerCapture?.(event.pointerId)
    const row = handle.closest('.music-system')!
    grab = { system, x: local(event, row).x, pointer: { x: event.clientX, y: event.clientY } }
    const move = (e: PointerEvent) => {
      if (grab) grab = { system, x: local(e, row).x, pointer: { x: e.clientX, y: e.clientY } }
    }
    const release = () => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', release)
      handle.removeEventListener('pointercancel', release)
      const at = destination?.at
      grab = null
      if (at !== undefined) player.seek(at)
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', release)
    handle.addEventListener('pointercancel', release)
  }

  /** the bar-number strip's touch press that opens the bar menu */
  let barPress: ReturnType<typeof setTimeout> | undefined
  const uid = $props.id()

  /** Scroll the cursor's system into view while playing. */
  let shownSystem = -1
  $effect(() => {
    const s = cursor?.system ?? -1
    if (s >= 0 && s !== shownSystem) {
      shownSystem = s
      // the cursor also shows while Play waits for sound (jsdom has no scrollIntoView)
      scrollIntoViewGently(targets[s]?.parentElement, { block: 'nearest' })
    }
  })

  /** Chord symbols sit above the staff and above the bar's highest note. */
  const chordTop = (bar: DrawnBar) =>
    Math.max(2, Math.min(first(bar).top - 34, ...first(bar).events.map((e) => e.box.y - 24)))

  const beatX = (bar: DrawnBar, beat: number) =>
    cursorX(bar, (beat - 1) * (TICKS_PER_WHOLE / bar.timeSig[1]), bar.ticks)
  /** where the open lyrics field sits: its system and its place there */
  const lyricSpot = $derived.by(() => {
    const field = lyricField
    if (!field) return null
    for (const [system, bars] of drawn.entries()) {
      const spot = bars && lyricFieldAt(bars, controller.track, field)
      if (spot) return { system, ...spot }
    }
    return null
  })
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
  aria-describedby="{uid}-keys"
  onpointerdown={(event) => {
    // the page around the systems (margins, title, the gaps between systems) is empty
    if (
      event.button === 0 &&
      (event.target as Element).matches(
        '.music-score, .music-paper, .music-system, .music-title, .music-composer',
      )
    )
      onClear()
  }}
>
  <!-- the key summary is the score's description, not a tooltip over the staff -->
  <span id="{uid}-keys" hidden>{t('keyboardShortcuts')}</span>
  <div class="music-paper" style:zoom style:max-width="{PAGE_MAX / zoom}px">
    {#if renaming}
      <input
        class="music-title music-title-field"
        value={controller.doc.meta.title}
        aria-label={t('title')}
        maxlength="200"
        use:focusField
        onkeydown={(event) => {
          if (event.key !== 'Enter' && event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          endRename(event.currentTarget, event.key === 'Escape')
        }}
        onblur={(event) => endRename(event.currentTarget, false)}
      />
    {:else}
      <!-- the Song tab's Title field is the keyboard route; a double click is a shortcut -->
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <h1 class="music-title" ondblclick={() => (renaming = true)}>
        {controller.doc.meta.title}
      </h1>
    {/if}
    {#if controller.doc.meta.composer}
      <p class="music-composer">{controller.doc.meta.composer}</p>
    {/if}
    {#each systems as system, index (index)}
      <div class="music-system" data-system={index}>
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
          class="music-system-svg"
          class:over-head={hoverHead}
          style:height="{system.spec.height}px"
          bind:this={targets[index]}
          onpointerdown={(event) => pointerDown(event, index)}
          onpointermove={(event) => pointerMove(event, index)}
          onpointerup={pointerUp}
          onpointercancel={pointerCancel}
          onpointerleave={() => {
            if (!press) {
              ghost = null
              hoverHead = false
            }
          }}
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
                    class:editing={staff.track === controller.track}
                    class:muted={!!track?.mix.mute}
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
            {@const preview = previewChords?.get(`${bar.section}:${bar.bar}`)}
            {#each preview ?? laid?.chords ?? [] as chord (chord.beat)}
              <button
                type="button"
                class="music-chord"
                data-key="{bar.section}:{bar.bar}:{chord.beat}"
                onkeydown={(event) => rove(event, '.music-chord')}
                onfocus={(event) => roved(event, '.music-chord')}
                class:preview={!!preview}
                style:left="{beatX(bar, chord.beat)}px"
                style:top="{chordTop(bar)}px"
                title={t('editChord')}
                onclick={(event) =>
                  onChord(bar.section, bar.bar, chord.beat, {
                    x: event.clientX,
                    y: event.clientY,
                  })}>{chord.symbol}</button
              >
            {/each}
            {@const place = offsets[index]! + b}
            {#if loopBars && inRange(loopBars, place)}
              <!-- the loop range: its own band along the top of the bar-number strip -->
              <span
                class="music-loop-band"
                class:start={place === loopBars.from}
                class:end={place === loopBars.to}
                style:left="{bar.x}px"
                style:width="{bar.width}px"
                title={t('loopBand', { from: loopBars.from + 1, to: loopBars.to + 1 })}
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
              data-key={place}
              onkeydown={(event) => rove(event, '.music-bar-number')}
              onfocus={(event) => roved(event, '.music-bar-number')}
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
                // a touch press opens the bar menu (Bars and sections)
                clearTimeout(barPress)
                if (event.pointerType === 'touch') {
                  const at = { x: event.clientX, y: event.clientY }
                  barPress = setTimeout(() => onBarMenu(bar.section, bar.bar, at), 500)
                }
              }}
              onpointerup={() => clearTimeout(barPress)}
              onpointercancel={() => clearTimeout(barPress)}
              oncontextmenu={(event) => {
                event.preventDefault()
                clearTimeout(barPress)
                onBarMenu(bar.section, bar.bar, { x: event.clientX, y: event.clientY })
              }}
              onpointerenter={(event) => {
                if (dragging && event.buttons & 1) onBar(place, true)
              }}>{place + 1}</button
            >
            {@const staff = editing(bar)}
            {#each staff?.events ?? [] as e (`${e.voice}:${e.note}`)}
              {#if staff && selectedSet.has(`${bar.section}:${bar.bar}:${e.voice}:${e.note}`)}
                <span
                  class="music-selected"
                  class:focus={`${bar.section}:${bar.bar}:${e.voice}:${e.note}` === focusKey}
                  style:left="{e.box.x - 3}px"
                  style:top="{Math.min(e.box.y, staff.top) - 3}px"
                  style:width="{e.box.w + 6}px"
                  style:height="{Math.max(e.box.y + e.box.h, staff.bottom) -
                    Math.min(e.box.y, staff.top) +
                    6}px"
                ></span>
              {/if}
            {/each}
            {#each staff ? undrawnSelected(bar, staff) : [] as slot (slot.address.note)}
              {@const x0 = cursorX(bar, slot.start, bar.ticks)}
              <span
                class="music-selected"
                class:focus={`${bar.section}:${bar.bar}:${slot.address.voice ?? 1}:${slot.address.note}` ===
                  focusKey}
                style:left="{x0}px"
                style:top="{staff!.top - 3}px"
                style:width="{Math.max(
                  12,
                  cursorX(bar, slot.start + slot.ticks, bar.ticks) - x0 - 4,
                )}px"
                style:height="{staff!.bottom - staff!.top + 6}px"
              ></span>
            {/each}
          {/each}
        {/if}
        {#if ghost?.system === index}
          {@const g = ghost}
          {@const y = g.top + g.step * g.half}
          {@const rx = g.half * 1.25}
          {@const up = g.step >= 4}
          <svg class="music-ghost" aria-hidden="true">
            {#each Array.from({ length: Math.max(0, Math.floor(-g.step / 2)) }, (_, k) => g.top - (k + 1) * 2 * g.half) as ly (ly)}
              <line x1={g.x - 4} x2={g.x + 2 * rx + 4} y1={ly} y2={ly} />
            {/each}
            {#each Array.from({ length: Math.max(0, Math.floor((g.step - 8) / 2)) }, (_, k) => g.top + (10 + 2 * k) * g.half) as ly (ly)}
              <line x1={g.x - 4} x2={g.x + 2 * rx + 4} y1={ly} y2={ly} />
            {/each}
            <ellipse
              cx={g.x + rx}
              cy={y}
              {rx}
              ry={g.half * 0.85}
              transform="rotate(-20 {g.x + rx} {y})"
              class:hollow={g.dur.base <= 2}
            />
            {#if g.dur.base > 1}
              <line
                x1={up ? g.x + 2 * rx - 0.6 : g.x + 0.6}
                x2={up ? g.x + 2 * rx - 0.6 : g.x + 0.6}
                y1={y}
                y2={up ? y - 7 * g.half : y + 7 * g.half}
              />
              {#each Array.from({ length: Math.max(0, Math.log2(g.dur.base) - 2) }, (_, k) => k) as k (k)}
                {@const sx = up ? g.x + 2 * rx - 0.6 : g.x + 0.6}
                {@const sy = up
                  ? y - 7 * g.half + k * 1.6 * g.half
                  : y + 7 * g.half - k * 1.6 * g.half}
                <path
                  class="flag"
                  d="M{sx} {sy} q {g.half * 1.6} {up ? g.half * 1.4 : -g.half * 1.4} {g.half *
                    1.2} {up ? g.half * 3.2 : -g.half * 3.2}"
                />
              {/each}
            {/if}
            {#if g.dur.dots}
              <circle cx={g.x + 2 * rx + 5} cy={y - (g.step % 2 === 0 ? g.half : 0)} r="1.8" />
            {/if}
            <text x={g.x + 2 * rx + (g.dur.dots ? 11 : 6)} y={y - g.half * 1.2}>{g.label}</text>
          </svg>
        {/if}
        {#if band?.system === index}
          <span
            class="music-band"
            style:left="{Math.min(band.x0, band.x1)}px"
            style:top="{Math.min(band.y0, band.y1)}px"
            style:width="{Math.abs(band.x1 - band.x0)}px"
            style:height="{Math.abs(band.y1 - band.y0)}px"
          ></span>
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
        {#if lyricSpot?.system === index}
          {@render lyricInput?.(lyricSpot)}
        {/if}
      </div>
    {/each}
    {#if !ready}
      <p class="music-loading">{t('loadingScore')}</p>
    {/if}
  </div>
</div>

{#if grab && destination}
  <span
    class="music-seek-hint"
    use:fitOverlay={{ x: grab.pointer.x + 12, y: grab.pointer.y, gap: 12 }}
    >{t('seekDestination', { bar: destination.bar, beat: destination.beat })}</span
  >
{/if}

<svelte:window
  onpointerup={() => {
    dragging = false
    clearTimeout(barPress)
  }}
/>
