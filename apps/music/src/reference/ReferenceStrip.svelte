<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { Params } from '@gladoffice/i18n'
  import type { MusicReference } from '@gladoffice/music-core'
  import { scoreTimeline } from '@gladoffice/music-core/conform'
  import { lateText } from '../late/strings.svelte'
  import type { MusicController } from '../controller.svelte'
  import type { Player } from '../player.svelte'
  import { REFERENCE_ACCEPT } from '../formats'
  import {
    detectTempo,
    recording,
    ReferencePlayback,
    takeFile,
    watchRecording,
    type Listen,
  } from './recording'

  let { controller, player, lang }: { controller: MusicController; player: Player; lang: string } =
    $props()

  const l = (key: Parameters<typeof lateText>[1], params?: Params) => lateText(lang, key, params)
  // the last one stays while the strip goes away with it
  let last: MusicReference | undefined
  const reference = $derived.by(() => (last = controller.doc.reference ?? last)!)
  const editable = $derived(!controller.readOnly && !controller.lockedElsewhere)
  // svelte-ignore state_referenced_locally
  const playback = new ReferencePlayback(player)
  // a song opened with its recording holds it from the first time the strip shows
  untrack(() => watchRecording(controller))
  let listen = $state<Listen>('both')
  /** undefined: not on this device; null: still loading */
  let peaks = $state.raw<Float32Array | null | undefined>(null)
  let notice = $state('')
  let busy = $state(false)
  let drag = $state<{ x: number; dx: number } | null>(null)
  let width = $state(1)
  let input = $state<HTMLInputElement>()
  /** peaks a second of the recording */
  const RATE = 100

  // every edit makes a new reference object: only another recording is read again
  const recordingHash = $derived(reference.hash)
  /** the same file chosen again on this device: its hash stays, its bytes are here now */
  let reread = $state(0)
  $effect(() => {
    const hash = recordingHash
    void reread
    peaks = null
    recording(hash).then(
      (buffer) => {
        if (controller.doc.reference?.hash !== hash) return
        playback.buffer = buffer
        peaks = buffer && peaksOf(buffer)
        untrack(restart)
      },
      (error: unknown) => {
        peaks = undefined
        notice = l('refFailed', { reason: String((error as Error)?.message ?? error) })
      },
    )
  })
  let offsetPlayed = 0
  let modePlayed: Listen = 'both'
  $effect(() => {
    const [now, mode] = [reference, listen]
    untrack(() => {
      playback.set(now, mode)
      // score nodes join the score's level only when started: a move or another mode while
      // playing starts both again from where the score is
      if (now.offsetMs !== offsetPlayed || mode !== modePlayed) restart()
      offsetPlayed = now.offsetMs
      modePlayed = mode
    })
  })
  const restart = () => player.playing && player.seek(player.position())
  $effect(() => () => playback.dispose())

  function peaksOf(buffer: AudioBuffer): Float32Array {
    const step = buffer.sampleRate / RATE
    const out = new Float32Array(Math.ceil(buffer.length / step))
    for (let c = 0; c < buffer.numberOfChannels; c++)
      buffer.getChannelData(c).forEach((x, i) => {
        const k = Math.floor(i / step)
        out[k] = Math.max(out[k]!, Math.abs(x))
      })
    return out
  }

  const timeline = $derived(scoreTimeline(controller.doc))
  const seconds = $derived(Math.max(timeline.end, 1))
  /** the waveform on the score's time line, one vertical stroke a column */
  const wave = $derived.by(() => {
    if (!peaks) return ''
    const offset = reference.offsetMs / 1000
    const step = Math.max(1, Math.ceil((seconds * RATE) / 400))
    const end = Math.min(peaks.length, (offset + seconds) * RATE)
    let d = ''
    for (let i = Math.max(0, Math.floor(offset * RATE)); i < end; i += step) {
      const peak = Math.max(...peaks.subarray(i, i + step)).toFixed(3)
      d += `M${(i / RATE - offset).toFixed(3)} -${peak}V${peak}`
    }
    return d
  })
  const dragSeconds = $derived(drag ? (drag.dx / width) * seconds : 0)

  function setOffset(offsetMs: number) {
    controller.apply([{ op: 'setReference', offsetMs: Math.round(offsetMs) }])
  }

  /** the recording plays on from this moment, now bar 1, and the score goes to bar 1 */
  function barOne() {
    setOffset((player.position() + reference.offsetMs / 1000) * 1000)
    const now = controller.doc.reference!
    // the seek starts the recording at once: it needs the new offset before the effect runs
    playback.set(now, listen)
    offsetPlayed = now.offsetMs
    player.seek(0)
  }

  async function run(task: () => Promise<void>) {
    busy = true
    notice = ''
    try {
      await task()
    } catch (error) {
      notice = l('refFailed', { reason: error instanceof Error ? error.message : String(error) })
    } finally {
      busy = false
    }
  }

  function picked() {
    const file = input?.files?.[0]
    if (input) input.value = ''
    if (file)
      void run(async () => {
        if (await takeFile(controller, file)) notice = l('refNotSame')
        else reread++
      })
  }

  async function heardTempo() {
    const heard = reference.hash
    const bpm = await detectTempo(reference, controller.doc.global.bpm)
    // a recording removed or replaced meanwhile sets nothing
    if (controller.doc.reference?.hash === heard) controller.apply([{ op: 'setGlobal', bpm }])
  }
</script>

<section class="music-reference" aria-label={l('refStrip', { name: reference.name })}>
  {#if peaks === undefined}
    <span>{l('refMissing', { name: reference.name })}</span>
    <input type="file" accept={REFERENCE_ACCEPT} hidden bind:this={input} onchange={picked} />
    <button
      type="button"
      class="music-tool"
      disabled={!editable || busy}
      onclick={() => input?.click()}>{l('refChoose')}</button
    >
  {:else}
    <div
      class="music-reference-wave"
      title={l('refDrag')}
      bind:clientWidth={width}
      role="slider"
      tabindex="0"
      aria-label={l('refDrag')}
      aria-valuenow={reference.offsetMs}
      aria-valuetext={`${reference.offsetMs} ms`}
      onkeydown={(event) => {
        const step = event.shiftKey ? 1000 : 50
        if (event.key === 'ArrowLeft') setOffset(reference.offsetMs + step)
        else if (event.key === 'ArrowRight') setOffset(reference.offsetMs - step)
      }}
      onpointerdown={(event) => {
        if (!editable) return
        event.currentTarget.setPointerCapture(event.pointerId)
        drag = { x: event.clientX, dx: 0 }
      }}
      onpointermove={(event) => drag && (drag = { ...drag, dx: event.clientX - drag.x })}
      onpointerup={() => {
        if (drag?.dx) setOffset(reference.offsetMs - dragSeconds * 1000)
        drag = null
      }}
      onpointercancel={() => (drag = null)}
    >
      <svg viewBox="0 -1 {seconds} 2" preserveAspectRatio="none" aria-hidden="true">
        {#each timeline.bars as bar (bar.bar)}
          <line class="music-reference-bar" x1={bar.start} x2={bar.start} y1="-1" y2="1" />
        {/each}
        <path class="music-reference-path" d={wave} transform="translate({dragSeconds} 0)" />
      </svg>
    </div>
    <span role="group" aria-label={l('refListen')}>
      {#each [['both', 'refBoth'], ['score', 'refScoreOnly'], ['reference', 'refReferenceOnly']] as const as [mode, key] (mode)}
        <button
          type="button"
          class="music-tool"
          aria-pressed={listen === mode}
          onclick={() => (listen = mode)}>{l(key)}</button
        >
      {/each}
    </span>
    <button
      type="button"
      class="music-tool"
      aria-pressed={reference.muted}
      disabled={!editable}
      onclick={() => controller.apply([{ op: 'setReference', muted: !reference.muted }])}
      >{l('refMute')}</button
    >
    <input
      type="range"
      min="0"
      max="2"
      step="0.05"
      aria-label={l('refVolume')}
      value={reference.volume}
      disabled={!editable}
      onchange={(event) =>
        controller.apply([{ op: 'setReference', volume: Number(event.currentTarget.value) }])}
    />
    <button
      type="button"
      class="music-tool"
      disabled={!editable || !player.playing}
      onclick={barOne}>{l('refBar1')}</button
    >
    <button
      type="button"
      class="music-tool"
      disabled={!editable || busy || !peaks}
      onclick={() => run(heardTempo)}>{l('refDetectTempo')}</button
    >
  {/if}
  <button
    type="button"
    class="music-tool"
    disabled={!editable}
    onclick={() => controller.apply([{ op: 'clearReference' }])}>{l('refRemove')}</button
  >
  {#if notice}<span role="status">{notice}</span>{/if}
</section>

<style>
  .music-reference {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-4);
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
    color: var(--text-secondary);
    font-size: var(--text-sm);
  }
  .music-reference-wave {
    flex: 1 1 100%;
    height: 40px;
    cursor: ew-resize;
    touch-action: none;
  }
  .music-reference-wave svg {
    width: 100%;
    height: 100%;
  }
  .music-reference-path {
    stroke: var(--accent);
  }
  .music-reference-bar {
    stroke: var(--border);
  }
  .music-reference-path,
  .music-reference-bar {
    vector-effect: non-scaling-stroke;
  }
</style>
