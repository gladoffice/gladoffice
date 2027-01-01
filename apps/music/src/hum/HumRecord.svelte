<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onDestroy, untrack } from 'svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import type { Params } from '@gladoffice/i18n'
  import { barTicks, clefChangeAt, clickBeats, loadLateOps } from '@gladoffice/music-core'
  import {
    humInsertOps,
    humSetting,
    humTargetError,
    writeHum,
    type HumNote,
  } from '@gladoffice/music-core/hum'
  import { canOpenMicrophone, deniedMicrophone } from '@gladoffice/platform/microphone'
  import { SoundOutputError } from '@gladoffice/platform/sound-output'
  import { soundOutputText } from '@gladoffice/ui/sound-output'
  import { closeInEditor, fitOverlay, holdFocus, showPopover } from '../overlay'
  import { lateText } from '../late/strings.svelte'
  import type { MusicController } from '../controller.svelte'
  import type { MusicKey } from '../strings'
  import { decodeHumFile, HumFileError } from './decode'
  import { hearTake } from './hear'
  import { startHumTake, type HumTake } from './record'
  import { trackReplaced, type PressedTarget } from './target'

  /**
   * Record melody (docs/spec/music/hum.md): count-in, take, analysis, preview, Insert. With
   * `file` (From an audio file) the file is decoded and heard instead, with no microphone.
   */
  let {
    controller,
    t,
    lang,
    countIn,
    at,
    target: pressed,
    front = true,
    file,
    onClose,
  }: {
    controller: MusicController
    t: (key: MusicKey, params?: Params) => string
    lang: string
    countIn: number
    at: { x: number; y: number }
    /**
     * where the take goes, taken when Record melody was pressed (`recordTarget`): a selection
     * made while this loads never moves it, and a track deleted meanwhile closes it
     */
    target?: PressedTarget
    /** the tab is in front: behind, the take records on while its meter and clock rest */
    front?: boolean
    file?: File
    onClose: () => void
  } = $props()

  type LateKey = Parameters<typeof lateText>[1]
  const l = (key: LateKey, params?: Params) => lateText(lang, key, params)
  const titleId = $props.id()

  function settle(at: MusicController, given: PressedTarget | undefined) {
    const target = given ?? at.recordTarget()
    const clef =
      clefChangeAt(at.doc, target.track, target) ??
      at.doc.tracks.find((track) => track.id === target.track)?.clef
    return { target, setting: humSetting(at.doc, target), clef }
  }
  // svelte-ignore state_referenced_locally
  const { target, setting, clef } = settle(controller, pressed)

  type Phase =
    | { kind: 'starting' | 'recording' | 'analysing' }
    | { kind: 'preview'; notes: HumNote[]; downbeat?: number }
    | { kind: 'error'; message: string }
  let phase = $state.raw<Phase>({ kind: 'starting' })
  // svelte-ignore state_referenced_locally
  const countInBeats =
    Math.max(1, countIn) *
    Math.round((setting.timeSig[0] * 4) / setting.timeSig[1] / clickBeats(setting.timeSig))
  let beatsLeft = $state(countInBeats)
  let seconds = $state(0)
  let level = $state(0)
  let grid = $state<8 | 16>(8)
  /** the metronome a take was sung to; a file has none, so its tempo is estimated */
  const clicks = $derived(
    phase.kind === 'preview' && phase.downbeat !== undefined
      ? { bpm: setting.bpm, downbeat: phase.downbeat }
      : {},
  )
  /** the octave set with − and +; until then the automatic one, which follows the grid */
  let handOctave = $state<number | null>(null)
  // the octave that puts the melody's middle on the staff (treble B4, bass D3): only the
  // notes the take writes (sound in the count-in chooses none), on the grid the dialog shows
  const autoOctave = $derived.by(() => {
    if (phase.kind !== 'preview') return 0
    const sung = writeHum(
      { notes: phase.notes },
      { ...clicks, timeSig: setting.timeSig, grid, inKey: false },
    ).quantized
    const sorted = sung.map((n) => n.midi).sort((a, b) => a - b)
    const middle = sorted[sorted.length >> 1]
    const centre = clef === 'bass' ? 50 : 71
    return middle === undefined ? 0 : Math.max(-2, Math.min(2, Math.round((centre - middle) / 12)))
  })
  const octave = $derived(handOctave ?? autoOctave)
  let asSung = $state(false)
  let toKey = $state(true)

  let take: HumTake | null = null
  let frame = 0
  let analysis: AbortController | null = null
  let closed = false

  const keyName = (key: string) => {
    const [tonic, mode] = key.split(' ')
    return t(mode === 'minor' ? 'keyMinor' : 'keyMajor', { tonic: tonic ?? key })
  }
  const failed = (error: unknown) =>
    l('humFailed', { reason: error instanceof Error ? error.message : String(error) })

  function watch() {
    if (!take) return
    const now = take.position()
    beatsLeft = now.beatsLeft
    seconds = now.seconds
    level = take.level()
    // the take ends itself at its limit with its last block kept, then is handed over
    if (now.ended) return void stop()
    frame = requestAnimationFrame(watch)
  }

  async function start() {
    phase = { kind: 'starting' }
    beatsLeft = countInBeats
    seconds = 0
    // a score that cannot take the notes never asks for the microphone
    // nor for a destination gone since the dialog opened (its track deleted): again on Record again
    // nor for a track made anew with the pressed one's id
    if (controller.readOnly || controller.lockedElsewhere || gone()) return close()
    if (file) return void hearFile(file)
    if (!canOpenMicrophone() || typeof AudioContext === 'undefined')
      return void (phase = { kind: 'error', message: l('humUnsupported') })
    try {
      // Insert respells the notes: no take is sung that could not go in
      await loadLateOps()
      if (closed) return
      const opened = await startHumTake({ ...setting, countIn })
      if (closed) return opened.cancel()
      take = opened
    } catch (error) {
      const name = error instanceof DOMException ? error.name : ''
      const message = deniedMicrophone(error)
        ? l('humDenied')
        : name === 'NotFoundError' || name === 'OverconstrainedError'
          ? l('humNoMicrophone')
          : error instanceof SoundOutputError
            ? await soundOutputText(error, lang)
            : failed(error)
      return void (phase = { kind: 'error', message })
    }
    phase = { kind: 'recording' }
  }
  // the meter runs while recording in front; behind, only the take's end is looked for, so
  // a take that reaches its limit is still handed over (docs/spec/shell.md, Background tabs rest)
  $effect(() => {
    if (phase.kind !== 'recording') return
    if (!front) {
      const timer = setInterval(() => take?.position().ended && void stop(), 1000)
      return () => clearInterval(timer)
    }
    untrack(watch)
    return () => cancelAnimationFrame(frame)
  })

  const taken = $derived(!file && ['recording', 'analysing', 'preview'].includes(phase.kind))
  $effect(() => {
    if (!taken) return
    controller.taking = l('humTitle')
    return () => (controller.taking = null)
  })

  async function stop() {
    if (!take) return
    cancelAnimationFrame(frame)
    const audio = take.stop()
    take = null
    level = 0
    phase = { kind: 'analysing' }
    analysis = new AbortController()
    try {
      const notes = await hearTake(audio.samples, audio.sampleRate, {
        signal: analysis.signal,
        bpm: setting.bpm,
      })
      if (closed) return
      // a new take's octave is the automatic one again
      handOctave = null
      phase = { kind: 'preview', notes, downbeat: audio.downbeat }
    } catch (error) {
      if (!closed) phase = { kind: 'error', message: failed(error) }
    } finally {
      analysis = null
    }
  }

  const FILE_REFUSALS = {
    tooLarge: 'humFileTooLarge',
    tooLong: 'humFileTooLong',
    undecodable: 'humFileUndecodable',
  } as const satisfies Record<HumFileError['reason'], LateKey>

  /** a picked file: decoded on this page, heard in the Worker, with no metronome */
  async function hearFile(picked: File) {
    phase = { kind: 'analysing' }
    analysis = new AbortController()
    const name = picked.name
    try {
      await loadLateOps()
      const { samples, sampleRate } = await decodeHumFile(picked, name, analysis.signal)
      const notes = await hearTake(samples, sampleRate, { signal: analysis.signal })
      if (!closed) phase = { kind: 'preview', notes }
    } catch (error) {
      if (closed) return
      const message =
        error instanceof HumFileError
          ? l(FILE_REFUSALS[error.reason], { name })
          : l('humFileFailed', {
              name,
              reason: error instanceof Error ? error.message : String(error),
            })
      phase = { kind: 'error', message }
    } finally {
      analysis = null
    }
  }

  function end() {
    closed = true
    cancelAnimationFrame(frame)
    take?.cancel()
    take = null
    analysis?.abort()
  }
  onDestroy(end)
  function close() {
    end()
    onClose()
  }

  // steps 5 to 7 on this thread: every option shows at once
  const result = $derived(
    phase.kind === 'preview'
      ? writeHum(
          { notes: phase.notes },
          {
            ...clicks,
            timeSig: setting.timeSig,
            grid,
            octave,
            inKey: !asSung,
            ...(toKey ? { toKey: setting.key } : {}),
          },
        )
      : undefined,
  )
  const ops = $derived(result ? humInsertOps(controller.doc, result.bars, target) : [])

  // the preview strip: one cell per bar, beat lines, notes to scale
  const BAR_WIDTH = 96
  const HEIGHT = 56
  const barLength = barTicks(setting.timeSig)
  const beatTicks = clickBeats(setting.timeSig) * 48
  const strip = $derived.by(() => {
    const notes = result?.quantized ?? []
    const count = Math.max(
      1,
      Math.ceil(Math.max(0, ...notes.map((n) => n.startTick + n.ticks)) / barLength),
    )
    const low = Math.min(...notes.map((n) => n.midi))
    const high = Math.max(...notes.map((n) => n.midi))
    const span = Math.max(12, high - low)
    const y = (midi: number) => 4 + ((high - midi) * (HEIGHT - 12)) / span
    return {
      width: count * BAR_WIDTH,
      beats: Array.from({ length: Math.floor((count * barLength) / beatTicks) }, (_, i) => i),
      bars: count,
      notes: notes.map((n) => ({
        x: (n.startTick / barLength) * BAR_WIDTH,
        w: Math.max(2, (n.ticks / barLength) * BAR_WIDTH - 1),
        y: y(n.midi),
      })),
    }
  })

  /** the destination is no longer the one pressed (its track deleted, or made anew) */
  const gone = () =>
    humTargetError(controller.doc, target) !== undefined || trackReplaced(controller, target)

  function insert() {
    if (!ops.length) return
    if (gone()) return close()
    const applied = controller.apply(ops)
    if ('failure' in applied) phase = { kind: 'error', message: failed(applied.failure.error) }
    else close()
  }

  void start()
</script>

<!-- a manual popover: Escape and a press elsewhere in the editor close it, and closing drops
     the take; leaving the tab never does (docs/spec/music/hum.md, Record melody). Record
     melody's own button closes it on its click (MusicToolbar). -->
<div
  class="music-popover music-hum gladoffice-dialog"
  popover="manual"
  role="dialog"
  aria-labelledby={titleId}
  tabindex="-1"
  use:showPopover
  use:holdFocus
  use:fitOverlay={at}
  use:closeInEditor={{ close, keep: '.music-record-melody' }}
>
  <div class="gladoffice-dialog-header">
    <h2 class="gladoffice-dialog-title" id={titleId}>{l(file ? 'humFileTitle' : 'humTitle')}</h2>
    <button
      data-close
      type="button"
      class="gladoffice-dialog-close"
      aria-label={t('close')}
      onclick={close}
    ></button>
  </div>
  {#if phase.kind === 'error'}
    <p class="music-error" role="alert">{phase.message}</p>
    <div class="gladoffice-dialog-actions">
      <button type="button" onclick={close}>{t('close')}</button>
    </div>
  {:else if phase.kind === 'starting' || phase.kind === 'recording'}
    <p class="music-hum-status" aria-live="polite">
      {beatsLeft > 0 ? l('humCountIn', { beats: beatsLeft }) : l('humRecording')}
    </p>
    <div class="music-hum-take">
      <meter class="music-hum-level" aria-label={l('humLevel')} min="0" max="1" value={level}
      ></meter>
      <span class="music-hum-time" dir="ltr"
        >{Math.floor(seconds / 60)}:{String(Math.floor(seconds % 60)).padStart(2, '0')}</span
      >
    </div>
    <div class="gladoffice-dialog-actions">
      <button type="button" onclick={close}>{t('cancel')}</button>
      <button
        type="button"
        class="gladoffice-dialog-primary music-hum-stop"
        disabled={phase.kind !== 'recording'}
        onclick={() => void stop()}>{l('humStop')}</button
      >
    </div>
  {:else if phase.kind === 'analysing'}
    <p class="music-hum-status" aria-live="polite">{l('humAnalysing')}</p>
    {#if file}<p class="music-hum-file-note">{l('humFileNote')}</p>{/if}
    <div class="gladoffice-dialog-actions">
      <button type="button" onclick={close}>{t('cancel')}</button>
    </div>
  {:else if result}
    {#if result.quantized.length}
      <p class="music-hum-status" role="status">
        {l('humSummary', {
          notes: result.quantized.length,
          bars: strip.bars,
          key: keyName(result.sungKey),
        })}
      </p>
      <div class="music-hum-strip">
        <svg
          role="img"
          aria-label={l('humPreview')}
          width={strip.width}
          height={HEIGHT}
          viewBox="0 0 {strip.width} {HEIGHT}"
        >
          {#each strip.beats as beat (beat)}
            <line
              class={(beat * beatTicks) % barLength === 0 ? 'bar' : 'beat'}
              x1={(beat * beatTicks * BAR_WIDTH) / barLength}
              x2={(beat * beatTicks * BAR_WIDTH) / barLength}
              y1="0"
              y2={HEIGHT}
            />
          {/each}
          {#each strip.notes as note, i (i)}
            <rect x={note.x} y={note.y} width={note.w} height="6" rx="2" />
          {/each}
        </svg>
      </div>
    {:else}
      <p class="music-error" role="alert">
        {file ? l('humFileNothing', { name: file.name }) : l('humNothing')}
      </p>
    {/if}
    {#if file}<p class="music-hum-file-note">{l('humFileNote')}</p>{/if}
    <div class="music-hum-options">
      <div class="music-field">
        <span id="{titleId}-grid">{l('humGrid')}</span>
        <Select
          bind:value={grid}
          labelledby="{titleId}-grid"
          options={[
            { value: 8 as const, label: l('humEighths') },
            { value: 16 as const, label: l('humSixteenths') },
          ]}
        />
      </div>
      <div class="music-field" role="group" aria-label={l('humOctave')}>
        <span>{l('humOctave')}</span>
        <span class="music-hum-octave">
          <button
            type="button"
            aria-label={l('humOctaveDown')}
            disabled={octave <= -2}
            onclick={() => (handOctave = octave - 1)}>−</button
          >
          <output dir="ltr">{octave > 0 ? `+${octave}` : octave}</output>
          <button
            type="button"
            aria-label={l('humOctaveUp')}
            disabled={octave >= 2}
            onclick={() => (handOctave = octave + 1)}>+</button
          >
        </span>
      </div>
    </div>
    <label class="music-check" title={l('humAsSungTooltip')}>
      <input type="checkbox" class="music-hum-as-sung" bind:checked={asSung} />
      <span>{l('humAsSung')}</span>
    </label>
    <label class="music-check">
      <input type="checkbox" class="music-hum-to-key" bind:checked={toKey} />
      <span>{l('humToKey', { key: keyName(setting.key) })}</span>
    </label>
    <div class="gladoffice-dialog-actions">
      <button type="button" onclick={close}>{t('cancel')}</button>
      {#if !file}
        <button type="button" class="music-hum-again" onclick={() => void start()}
          >{l('humAgain')}</button
        >
      {/if}
      <button
        type="button"
        class="gladoffice-dialog-primary music-hum-insert"
        disabled={!ops.length}
        onclick={insert}>{l('humInsert')}</button
      >
    </div>
  {/if}
</div>

<style>
  .music-hum.gladoffice-dialog {
    width: 360px;
  }
  .music-hum-status {
    margin: var(--space-2) 0;
  }
  .music-hum-file-note {
    margin: 0 0 var(--space-2);
    color: var(--text-muted);
  }
  .music-hum-take {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-bottom: var(--space-2);
  }
  .music-hum-level {
    flex: 1;
  }
  .music-hum-time {
    font-variant-numeric: tabular-nums;
  }
  .music-hum-strip {
    overflow-x: auto;
    margin-bottom: var(--space-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface-subtle);
  }
  .music-hum-strip svg {
    display: block;
  }
  .music-hum-strip line.beat {
    stroke: var(--border-subtle);
  }
  .music-hum-strip line.bar {
    stroke: var(--border-strong);
  }
  .music-hum-strip rect {
    fill: var(--accent);
  }
  .music-hum-options {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    margin-bottom: var(--space-2);
  }
  .music-hum-octave {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
  }
  .music-hum-octave output {
    min-width: 2ch;
    text-align: center;
  }
  .music-hum-octave button,
  .music-hum-insert,
  .music-hum-again {
    cursor: pointer;
  }
</style>
