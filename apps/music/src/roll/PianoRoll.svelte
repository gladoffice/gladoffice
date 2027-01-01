<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import {
    loadLateOps,
    notesTracks,
    parseKey,
    pitchName,
    PRESETS,
    TICKS_PER_QUARTER,
    type Duration,
    type MusicDoc,
    type VoiceNo,
  } from '@gladoffice/music-core'
  import LazySelect from '@gladoffice/ui/svelte/LazySelect.svelte'
  import type { Params } from '@gladoffice/i18n'
  import type { Address, MusicController } from '../controller.svelte'
  import { blackKey, chordMove, entryAction, voiceView } from '../entry'
  import { inRange, playbackAt, type BarRange } from '../loop'
  import { trackName } from '../names'
  import type { Player } from '../player.svelte'
  import { arrangementOf } from '../score-read'
  import type { MusicKey, MusicStrings } from '../strings'
  import { zoomStep, zoomTo } from '../zoom'
  import CurveRow from './CurveRow.svelte'
  import {
    endWidth,
    entryAt,
    gridStep,
    head,
    inBand,
    reshape,
    resizeBy,
    rollModel,
    selection,
    shift,
    snap,
    type Change,
    type RollNote,
  } from './roll'
  import './roll.css'

  let {
    controller,
    player,
    strings,
    t,
    keys,
    voice,
    onVoice,
    inputDur,
    selected,
    sound,
    apply,
    bars,
    loopBars,
    onBar,
    onClear,
    zoom = $bindable(),
    fitted = $bindable(),
  }: {
    controller: MusicController
    player: Player
    strings: MusicStrings
    t: (key: MusicKey, params?: Params) => string
    keys: string
    voice: VoiceNo
    onVoice: (voice: VoiceNo) => void
    inputDur: Duration
    selected: Address[]
    sound: (pitches: number[]) => void
    apply: (ops: unknown[], accept?: (before: MusicDoc, after: MusicDoc) => boolean) => boolean
    bars: BarRange | null
    loopBars: BarRange | null
    onBar: (index: number, extend: boolean) => void
    onClear: () => void
    zoom: number
    fitted: boolean
  } = $props()

  // the ops it sends are in its own chunk
  void loadLateOps()

  const uid = $props.id()
  const keyWidth = 96
  const base = 40 / TICKS_PER_QUARTER
  const px = $derived(base * zoom)
  const model = $derived(rollModel(controller.doc, controller.track))
  const chosen = $derived(selection(model, selected, controller.pitch))
  const key = $derived(parseKey(controller.doc.global.key) ?? parseKey('C major')!)
  const tracks = $derived(notesTracks(controller.doc))
  let host: HTMLDivElement, grid: HTMLDivElement
  const row = window.matchMedia?.('(pointer: coarse)').matches ? 20 : 14
  let width = $state(0),
    height = $state(0)
  let left = $state(0),
    top = $state(0)
  const y = (pitch: number) => (127 - pitch) * row
  const pitchAt = (y: number) => 127 - Math.floor(y / row)
  const visible = $derived(
    model.bars.slice(
      Math.max(0, model.indexAt(left / px) - 1),
      model.indexAt((left + width) / px) + 2,
    ),
  )
  const notes = $derived(
    [...new Set(visible.flatMap((b) => b.notes))].filter(
      (n) => !height || (y(n.pitch) >= top - 2 * row && y(n.pitch) <= top + height + row),
    ),
  )
  const focus = () => host.focus({ preventScroll: true })
  function scroll() {
    left = host.scrollLeft
    top = host.scrollTop
  }
  $effect(() => {
    const observer = new ResizeObserver(([entry]) => {
      width = entry!.contentRect.width - keyWidth
      height = (entry!.contentRect.height ?? 0) - grid.offsetTop
    })
    observer.observe(host)
    return () => observer.disconnect()
  })
  $effect(() => {
    if (fitted && width > 0) {
      const end = model.bars.find((b) => b.section !== model.bars[0]!.section)?.start ?? model.total
      zoom = zoomTo(Math.min(1, Math.floor((width / (end * base)) * 100) / 100))
    }
  })
  $effect(() => {
    const editor = host.closest<HTMLElement>('.gladoffice-music')!
    function wheel(event: WheelEvent) {
      if (!(event.ctrlKey || event.metaKey) || !event.deltaY) return
      event.preventDefault()
      fitted = false
      zoom = zoomStep(zoom, event.deltaY < 0 ? 1 : -1)
    }
    editor.addEventListener('wheel', wheel, { passive: false })
    return () => editor.removeEventListener('wheel', wheel)
  })

  let shown = ''
  $effect(() => {
    const a = controller.selection?.focus
    const bar = a ? model.barAt(a.section, a.bar) : bars && model.bars[bars.from]
    const note = a ? [...selection(model, [a], controller.pitch)][0] : model.notes[0]
    const event =
      a && voiceView(controller.doc, controller.track, a.section, a.bar, a.voice)?.timed[a.note - 1]
    const x = (bar ? bar.start + (event?.start ?? 0) : (note?.start ?? 0)) * px
    const at = y(note?.pitch ?? 60)
    if (width <= 0 || height <= 0) return
    const initial = shown !== controller.track
    shown = controller.track
    if (!initial && !a && !bar) return
    if (initial || x < host.scrollLeft || x + 2 > host.scrollLeft + width)
      host.scrollLeft = Math.max(0, x - width / 3)
    if (initial || (note && (at < host.scrollTop || at + row > host.scrollTop + height)))
      host.scrollTop = Math.max(0, at - height / 2)
    scroll()
  })

  function select(list: RollNote[], whole = false) {
    if (!list.length) return
    onVoice(list[0]!.voice)
    controller.select(
      head(list[0]!),
      false,
      !whole && list.length === 1 ? list[0]!.pitch : undefined,
    )
    if (list.length > 1) controller.select(head(list.at(-1)!), true)
  }
  function edit(list: RollNote[], change: Change) {
    const preset = tracks.find((t) => t.id === controller.track)!.instrument.preset
    const range = PRESETS[preset]?.range
    const target = list.map((n) => ({
      start: n.start + (change.moveTicks ?? 0),
      pitch: n.pitch + shift(n, change),
      voice: n.voice,
    }))
    const inside = (pitch: number) => !range || (pitch >= range[0] && pitch <= range[1])
    if (
      !apply(reshape(controller.track, list, change), () =>
        list.every((n, i) => !inside(n.pitch) || inside(target[i]!.pitch)),
      )
    )
      return
    if (change.remove) return onClear()
    const moved = target
      .map((p) =>
        model.bars[model.indexAt(p.start)]!.notes.find(
          (n) => n.voice === p.voice && n.pitch === p.pitch && Math.abs(n.start - p.start) < 1e-6,
        ),
      )
      .filter((n): n is RollNote => !!n)
    select(moved)
    sound([target[0]!.pitch])
  }
  function write(x: number, y: number) {
    const op = entryAt(model, x / px, pitchAt(y), inputDur, voice)
    if (!op || !apply([op])) return
    const { bar, at, pitch } = op.notes[0]!
    const b = model.barAt(op.section, bar)
    select(
      b.notes.filter((n) => n.voice === voice && n.pitch === pitch && n.start === b.start + at),
    )
    sound([pitch])
  }
  function keydown(event: KeyboardEvent) {
    if (event.target !== host) return
    const action = entryAction(event)
    if (event.key === 'Escape' && drag) drag = null
    else if (chosen.size && action?.kind === 'rest') edit([...chosen], { remove: true })
    else if (chosen.size && action?.kind === 'pitch') {
      const pitch = controller.pitch
      const chord =
        pitch !== undefined &&
        chordMove(controller.doc, controller.track, selected[0]!, pitch, action)
      edit(
        [...chosen],
        chord
          ? { semitones: chord.to - pitch! }
          : { steps: action.steps, semitones: action.semitones },
      )
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  type Point = { x: number; y: number }
  type Drag = {
    id: number
    from: Point
    note?: RollNote
    resize: boolean
    group: Set<RollNote>
    to?: Point
    change: Change
  }
  let drag = $state.raw<Drag | null>(null)
  let tap: (Point & { time: number }) | undefined
  let touch = false
  const band = $derived(
    drag?.to && !drag.note
      ? {
          x: Math.min(drag.from.x, drag.to.x),
          y: Math.min(drag.from.y, drag.to.y),
          w: Math.abs(drag.to.x - drag.from.x),
          h: Math.abs(drag.to.y - drag.from.y),
        }
      : null,
  )
  function point(e: MouseEvent) {
    const rect = grid.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }
  function down(e: PointerEvent) {
    if (e.button !== 0 || drag) return
    focus()
    touch = e.pointerType === 'touch'
    const from = point(e)
    const el = (e.target as Element).closest<HTMLElement>('.roll-note')
    const note = el ? notes[Number(el.dataset.index)] : undefined
    if (note && e.shiftKey) {
      controller.select(head(note), true)
      return
    }
    const resize = !!note && from.x >= (note.start + note.ticks) * px - endWidth(note.ticks * px)
    const group = note && !resize && chosen.has(note) ? chosen : new Set(note ? [note] : [])
    ;(el ?? grid).setPointerCapture?.(e.pointerId)
    drag = { id: e.pointerId, from, note, resize, group, change: {} }
  }
  function move(e: PointerEvent) {
    if (!drag || drag.id !== e.pointerId) return
    const { from, note, resize } = drag
    const to = point(e)
    const dx = to.x - from.x,
      dy = to.y - from.y
    if (!drag.to && Math.hypot(dx, dy) < 3) return
    if (touch && !note) {
      drag = null
      return
    }
    const step = gridStep(inputDur)
    const change = resize
      ? { lengthen: resizeBy(note!.ticks, dx / px, step) }
      : { moveTicks: snap(dx / px, step), semitones: Math.round(-dy / row) }
    drag = { ...drag, to, change }
  }
  function up(e: PointerEvent) {
    if (!drag || drag.id !== e.pointerId) return
    const { from, note, change, group } = drag
    const box = band
    drag = null
    if (note) {
      if (change.moveTicks || change.semitones || change.lengthen) edit([...group], change)
      else select([note])
    } else if (box) {
      select(
        inBand(
          model.notes,
          box.x / px,
          (box.x + box.w) / px,
          pitchAt(box.y + box.h),
          pitchAt(box.y),
          voice,
        ),
        true,
      )
    } else {
      onClear()
      if (touch) {
        if (
          tap &&
          e.timeStamp - tap.time < 400 &&
          Math.hypot(tap.x - from.x, tap.y - from.y) < row
        ) {
          write(from.x, from.y)
          tap = undefined
        } else tap = { ...from, time: e.timeStamp }
      }
    }
  }
  function doubleClick(e: MouseEvent) {
    if (touch || e.target !== grid) return
    const { x, y } = point(e)
    write(x, y)
  }

  const arrangement = $derived(arrangementOf(controller.doc))
  let cursor = $state<number | null>(null)
  $effect(() => {
    const playing = player.playing && !player.waiting && player.front
    let frame = 0
    function update() {
      const pos = playbackAt(arrangement, playing ? player.position() : player.at)
      const x = pos ? (model.barAt(pos.bar.section.id, pos.bar.bar).start + pos.tick) * px : null
      cursor = x
      if (!playing) return
      if (x !== null && width > 0 && (x < host.scrollLeft || x >= host.scrollLeft + width))
        host.scrollLeft = Math.floor(x / width) * width
      frame = requestAnimationFrame(update)
    }
    if (!playing && !player.cursorVisible) {
      cursor = null
      return
    }
    update()
    if (playing) return () => cancelAnimationFrame(frame)
  })
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  class="music-score music-roll"
  tabindex="0"
  role="application"
  dir="ltr"
  bind:this={host}
  aria-label={t('pianoRoll')}
  aria-describedby={uid}
  onkeydown={keydown}
  onscroll={scroll}
  style:--keys="{keyWidth}px"
  style:--row="{row}px"
>
  <span hidden id={uid}>{t('pianoRollHint')} {keys}</span>
  <div class="roll-sheet" style:width="{keyWidth + model.total * px}px">
    <div class="roll-ruler">
      {#each visible as b (b.index)}
        {@const picked = inRange(bars, b.index)}
        <div
          class="roll-label"
          style:left="{keyWidth + b.start * px}px"
          style:width="{b.ticks * px}px"
        >
          {#if b.bar === 1}<strong>{b.name}</strong>{/if}
          <button
            type="button"
            class="music-bar-number"
            class:selected={picked}
            aria-label={t('barN', { n: b.index + 1 })}
            aria-pressed={picked}
            onclick={(e) => {
              onBar(b.index, e.shiftKey)
              focus()
            }}>{b.index + 1}</button
          >
          {#if loopBars && inRange(loopBars, b.index)}
            <span
              class="music-loop-band"
              class:start={b.index === loopBars.from}
              class:end={b.index === loopBars.to}
              title={t('loopBand', { from: loopBars.from + 1, to: loopBars.to + 1 })}
            ></span>
          {/if}
        </div>
      {/each}
      <div class="roll-corner">
        <LazySelect
          aria-label={t('tracks')}
          value={controller.track}
          options={tracks.map((track) => ({ value: track.id, label: trackName(track, strings) }))}
          onchange={(e) => {
            onClear()
            controller.track = e.currentTarget.value
            focus()
          }}
        />
      </div>
    </div>
    {#each Array(128) as _, i (i)}
      {@const pitch = 127 - i}
      {@const name = pitchName(pitch, key)}
      <div class="roll-row" class:black={blackKey(pitch)}>
        <button
          type="button"
          aria-label={name}
          title={name}
          tabindex="-1"
          onclick={() => {
            sound([pitch])
            focus()
          }}>{pitch % 12 === 0 ? name : ''}</button
        >
      </div>
    {/each}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="roll-grid"
      bind:this={grid}
      onpointerdown={down}
      onpointermove={move}
      onpointerup={up}
      onpointercancel={() => (drag = null)}
      ondblclick={doubleClick}
    >
      {#each visible as b (b.index)}
        <div
          class="roll-bar"
          class:section={b.bar === 1}
          class:music-bar-selected={inRange(bars, b.index)}
          style:left="{b.start * px}px"
          style:width="{b.ticks * px}px"
          style:--beat="{b.beat * px}px"
        ></div>
      {/each}
      {#each notes as n, i (n)}
        {@const change = drag?.group.has(n) ? drag.change : undefined}
        {@const pitch = n.pitch + (change?.semitones ?? 0)}
        {@const length = (n.ticks + (change?.lengthen ?? 0)) * px}
        <span
          class="roll-note"
          class:music-selected={chosen.has(n)}
          class:other={voice !== n.voice}
          data-index={i}
          data-pitch={n.pitch}
          title={pitchName(n.pitch, key)}
          style:left="{(n.start + (change?.moveTicks ?? 0)) * px}px"
          style:top="{y(pitch)}px"
          style:width="{length}px"
          style:opacity={0.45 + 0.55 * n.vel}
        >
          <i style:width="{endWidth(length)}px"></i>
          {#if drag?.note === n && drag.to}<b>{pitchName(pitch, key)}</b>{/if}
        </span>
      {/each}
      {#if band}
        <span
          class="music-band"
          style:left="{band.x}px"
          style:top="{band.y}px"
          style:width="{band.w}px"
          style:height="{band.h}px"
        ></span>
      {/if}
      {#if cursor !== null}
        <span class="music-cursor" style:transform="translateX({cursor}px)"></span>
      {/if}
    </div>
    <CurveRow
      doc={controller.doc}
      {model}
      edited={controller.track}
      {strings}
      {t}
      {left}
      {width}
      {px}
      step={gridStep(inputDur)}
      cursor={bars ? model.bars[bars.from]!.start : 0}
      {apply}
    />
  </div>
</div>
