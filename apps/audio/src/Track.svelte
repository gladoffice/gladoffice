<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ArrowDownWideNarrow, Headphones, VolumeOff, X } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte'
  import type { Track } from '@gladoffice/audio-core'
  import type { AudioController } from './controller.svelte'
  import { clipEdges, waveBars } from './view'

  /** One track: its controls and its waveform (docs/spec/audio.md, Editor › Tracks). */
  let {
    controller,
    track,
    width,
    fill = false,
  }: {
    controller: AudioController
    track: Track
    width: number
    /** the only track: it takes the free height (docs/spec/audio.md, Editor) */
    fill?: boolean
  } = $props()

  let canvas: HTMLCanvasElement
  let height = $state(0)
  const selected = $derived(controller.selection.track === track.id)

  const frameAt = (x: number) => Math.max(0, Math.round(controller.scroll + x * controller.zoom))

  $effect(() => {
    const { zoom, scroll, selection, playhead, version, theme } = controller
    void version
    void theme
    const ctx = canvas?.getContext('2d')
    if (!ctx || !width) return
    const ratio = window.devicePixelRatio || 1
    // the measured height: redrawn when it changes (a single track fills the editor)
    const tall = height || canvas.clientHeight || 96
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(tall * ratio)
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    const style = getComputedStyle(canvas)
    const color = (name: string) => style.getPropertyValue(name).trim()
    ctx.clearRect(0, 0, width, tall)
    const columns = Math.max(1, Math.floor(width))
    const bars = waveBars(track, scroll, zoom, columns, tall)
    ctx.fillStyle = color('--au-wave')
    for (let x = 0; 2 * x < bars.length; x++) ctx.fillRect(x, bars[2 * x]!, 1, bars[2 * x + 1]!)
    // where clips meet (after Split, Cut or Paste): a thin line
    ctx.fillStyle = color('--au-tick')
    ctx.globalAlpha = 0.6
    for (const x of clipEdges(track, scroll, zoom, width)) ctx.fillRect(x, 0, 1, tall)
    ctx.globalAlpha = 1
    const toX = (frame: number) => (frame - scroll) / zoom
    if (selection.track === track.id) {
      ctx.fillStyle = color('--au-accent')
      if (selection.end > selection.start) {
        ctx.globalAlpha = 0.22
        ctx.fillRect(toX(selection.start), 0, (selection.end - selection.start) / zoom, tall)
        ctx.globalAlpha = 1
      } else ctx.fillRect(Math.round(toX(selection.start)), 0, 1, tall)
    }
    if (controller.playing) {
      ctx.fillStyle = color('--au-playhead')
      ctx.fillRect(Math.round(toX(playhead)), 0, 1, tall)
    }
  })

  let anchor = 0
  let dragging = false

  function down(event: PointerEvent) {
    if (event.button !== 0) return
    const frame = frameAt(event.offsetX)
    const { selection } = controller
    if (event.shiftKey && selection.track === track.id)
      anchor =
        Math.abs(frame - selection.start) < Math.abs(frame - selection.end)
          ? selection.end
          : selection.start
    else anchor = frame
    dragging = true
    canvas.setPointerCapture?.(event.pointerId)
    // a click while playing plays from there
    move(event, true)
  }

  function move(event: PointerEvent, seek = false) {
    if (!dragging) return
    const frame = frameAt(event.offsetX)
    controller.select(
      {
        track: track.id,
        start: Math.min(anchor, frame),
        end: Math.max(anchor, frame),
      },
      seek,
    )
  }

  function up() {
    dragging = false
  }

  const ducking = { amount: 12, attack: 0.05, release: 0.3 }
  function setDucking(key: 'amount' | 'attack' | 'release', value: number) {
    if (track.ducking && Number.isFinite(value))
      controller.setTrack(track.id, { ducking: { ...track.ducking, [key]: value } })
  }
</script>

<div class="au-track" class:au-selected={selected} class:au-fill={fill} data-au-track={track.id}>
  <div class="au-head">
    <div class="au-name" title={track.name}>{track.name}</div>
    <div class="au-head-row">
      <input
        type="range"
        min="0"
        max="2"
        step="0.01"
        value={track.volume}
        data-command="track.volume"
        aria-label={controller.t('volume')}
        title={controller.t('volume')}
        onchange={(e) => controller.setTrack(track.id, { volume: Number(e.currentTarget.value) })}
      />
      <button
        type="button"
        class="au-icon"
        data-command="track.mute"
        aria-label={controller.t('mute')}
        title={controller.t('mute')}
        aria-pressed={track.mute}
        onclick={() => controller.setTrack(track.id, { mute: !track.mute })}
        ><Icon icon={VolumeOff} size={14} /></button
      >
      <button
        type="button"
        class="au-icon"
        data-command="track.solo"
        aria-label={controller.t('solo')}
        title={controller.t('solo')}
        aria-pressed={track.solo}
        onclick={() => controller.setTrack(track.id, { solo: !track.solo })}
        ><Icon icon={Headphones} size={14} /></button
      >
      <button
        type="button"
        class="au-icon"
        data-command="track.ducking"
        aria-label={controller.t('ducking')}
        title={controller.t('ducking')}
        aria-pressed={!!track.ducking}
        onclick={() =>
          controller.setTrack(track.id, { ducking: track.ducking ? undefined : { ...ducking } })}
        ><Icon icon={ArrowDownWideNarrow} size={14} /></button
      >
      <button
        type="button"
        class="au-icon"
        data-command="track.remove"
        aria-label={controller.t('removeTrack')}
        title={controller.t('removeTrack')}
        onclick={() => controller.removeTrack(track.id)}><Icon icon={X} size={14} /></button
      >
    </div>
    {#if track.ducking}
      <div class="au-ducking">
        <label
          >{controller.t('duckAmount')}
          <input
            type="number"
            data-command="track.duckingSettings.amount"
            min={0}
            max={48}
            step={1}
            value={track.ducking.amount}
            onchange={(e) => setDucking('amount', Number(e.currentTarget.value))}
          /></label
        >
        {#each [['attack', 'duckAttack', 0.001, 2, 0.01], ['release', 'duckRelease', 0.01, 5, 0.01]] as const as [key, label, min, max, step] (key)}
          <label
            >{controller.t(label)}
            <UnitField
              value={track.ducking[key]}
              unit="s"
              {min}
              {max}
              {step}
              decimals={3}
              attrs={{ 'data-command': `track.duckingSettings.${key}` }}
              onCommit={(value) => value !== null && setDucking(key, value)}
            /></label
          >
        {/each}
      </div>
    {/if}
  </div>
  <div class="au-wave-box">
    <!-- a canvas has no role of its own (HTML-AAM): its picture is named as an image -->
    <!-- svelte-ignore a11y_no_interactive_element_to_noninteractive_role -->
    <canvas
      bind:this={canvas}
      bind:clientHeight={height}
      class="au-wave"
      role="img"
      aria-label={controller.t('waveform', { name: track.name })}
      onpointerdown={down}
      onpointermove={move}
      onpointerup={up}
      onpointercancel={up}
    ></canvas>
    {#if !track.clips.length}
      <!-- how sound comes in (docs/spec/audio.md, Where am I); clicks go to the waveform -->
      <p class="au-empty">{controller.t('emptyTrack')}</p>
    {/if}
  </div>
</div>

<style>
  .au-track {
    display: flex;
    flex: none;
    border-bottom: 1px solid var(--border);
    min-height: 96px;
  }
  .au-fill {
    flex: 1;
  }
  .au-fill .au-wave-box {
    min-height: 96px;
  }
  .au-fill .au-wave {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  .au-head {
    width: 200px;
    flex: none;
    padding: 6px 8px;
    border-right: 1px solid var(--border);
    background: var(--surface-subtle);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .au-selected .au-head {
    background: var(--active-bg);
  }
  .au-name {
    font-size: var(--text-sm);
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .au-head-row {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .au-head-row input {
    flex: 1;
    width: auto;
    min-width: 40px;
    cursor: pointer;
  }
  .au-ducking {
    display: grid;
    gap: 2px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
  }
  .au-ducking label {
    display: flex;
    justify-content: space-between;
    gap: 4px;
  }
  /* global: the time fields are drawn by UnitField */
  .au-ducking :global(input) {
    width: 64px;
    min-height: 24px;
  }
  .au-wave-box {
    position: relative;
    flex: 1;
    min-width: 0;
    display: flex;
  }
  .au-wave {
    flex: 1;
    min-width: 0;
    height: 96px;
    align-self: center;
    cursor: text;
    touch-action: none;
  }
  .au-empty {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    margin: 0;
    padding: 0 16px;
    text-align: center;
    font-size: var(--text-sm);
    color: var(--text-secondary);
    pointer-events: none;
  }
  /* a phone: the header above the waveform, which takes the whole width */
  @media (max-width: 600px) {
    .au-track {
      flex-direction: column;
    }
    .au-head {
      width: auto;
      border-right: 0;
      border-bottom: 1px solid var(--border);
    }
    .au-wave-box {
      flex: none;
      width: 100%;
    }
    .au-fill .au-wave-box {
      flex: 1;
    }
  }
</style>
