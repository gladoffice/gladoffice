<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The linked video or sound over the table: the picture with the cues at the playhead, the
     transport, and the waveform (docs/spec/subtitles.md, 9). Loaded with the first linked file. -->
<script lang="ts">
  import { ArrowLeftFromLine, ArrowRightFromLine, Pause, Play, X, ZoomIn, ZoomOut } from 'lucide'
  import type { IconNode } from 'lucide'
  import { onDestroy } from 'svelte'
  import { plainText } from '@gladoffice/subtitles-core/document'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { clock } from './clock'
  import type { SubtitleController } from './controller.svelte'
  import { readWave, wavePeaks, type Wave } from './wave'

  let { controller: c, front }: { controller: SubtitleController; front: boolean } = $props()

  const media = $derived(c.media!)
  let player: HTMLVideoElement
  let canvas = $state<HTMLCanvasElement>()
  let picture = $state(false)
  let wave = $state.raw<Wave | null>()
  let width = $state(0)
  /** ms a pixel */
  let scale = $state(10)
  /** ms at the waveform's start edge */
  let from = $state(0)
  /** the edge being dragged and where it is now */
  let drag = $state<{ edge: 'start' | 'end'; ms: number }>()

  const HEIGHT = 72
  const to = $derived(from + width * scale)
  const shown = $derived(
    c.doc.cues.filter((cue) => cue.start < to && cue.end > from && cue.end > cue.start),
  )
  const said = $derived(
    c.doc.cues
      .filter((cue) => cue.start <= c.playhead && cue.end > c.playhead)
      .map((cue) => plainText(c.doc.format, cue.text))
      .join('\n'),
  )

  $effect(() => {
    c.player = player
    // another file: its own picture and wave
    void media
    picture = false
    wave = undefined
    from = 0
  })

  async function loaded() {
    const { file } = media
    picture = player.videoWidth > 0
    c.seek(c.cue?.start ?? 0)
    const wanted = () => !closed && c.media?.file === file
    const read = await readWave(file, player.duration, wanted)
    if (wanted()) wave = read
  }
  let closed = false
  onDestroy(() => (closed = true))

  // the playhead moves with the sound while the tab is in front (Background tabs rest)
  $effect(() => {
    if (!c.playing || !front) return
    let frame = requestAnimationFrame(function step() {
      c.playhead = player.currentTime * 1000
      frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  })

  // the playhead stays in the waveform's view
  $effect(() => {
    if (width && (c.playhead < from || c.playhead > to))
      from = Math.max(0, c.playhead - (width * scale) / 10)
  })

  $effect(() => {
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx || !wave || !width) return
    const ratio = window.devicePixelRatio || 1
    canvas.width = Math.round(width * ratio)
    canvas.height = HEIGHT * ratio
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, width, HEIGHT)
    ctx.fillStyle = getComputedStyle(canvas).color
    const drawn = wavePeaks(wave, from, scale, Math.floor(width))
    const middle = HEIGHT / 2
    for (let x = 0; x < drawn.length / 2; x++) {
      const top = middle - drawn[2 * x + 1]! * middle
      ctx.fillRect(x, top, 1, Math.max(1, middle - drawn[2 * x]! * middle - top))
    }
  })

  const msAt = (event: PointerEvent) =>
    Math.max(0, from + (event.clientX - canvas!.getBoundingClientRect().left) * scale)

  function zoom(factor: number) {
    const at = (c.playhead - from) / scale
    scale = Math.max(1, Math.min(200, scale * factor))
    from = Math.max(0, c.playhead - at * scale)
  }

  const drop = () => {
    const { cue } = c
    if (cue && drag && drag.ms !== cue[drag.edge])
      c.setTimes(cue.id, { [drag.edge]: Math.round(drag.ms) })
    drag = undefined
  }
</script>

{#snippet tool(command: string, label: string, icon: IconNode, run: () => void, disabled = false)}
  <button
    type="button"
    class="gladoffice-tool-button"
    data-command={command}
    aria-label={label}
    title={label}
    {disabled}
    onclick={run}><Icon {icon} size={16} /></button
  >
{/snippet}

<section class="su-media" aria-label={c.t('media')} data-su-media>
  <div class="su-picture" class:su-sound={!picture}>
    <!-- the document's own cues are the captions, drawn over the picture -->
    <!-- svelte-ignore a11y_media_has_caption -->
    <video
      bind:this={player}
      src={media.url}
      preload="auto"
      playsinline
      onloadedmetadata={() => void loaded()}
      onplay={() => (c.playing = true)}
      onpause={() => (c.playing = false)}
      onseeked={() => (c.playhead = player.currentTime * 1000)}
      onerror={() => c.say(c.t('mediaFailed', { name: media.file.name }), true)}
    ></video>
    {#if said && picture}<p class="su-said" dir="auto">{said}</p>{/if}
  </div>
  <div class="su-transport" role="toolbar" aria-label={c.t('media')}>
    {@render tool('media.play', c.t(c.playing ? 'pause' : 'play'), c.playing ? Pause : Play, () =>
      c.togglePlay(),
    )}
    <output class="su-clock" dir="ltr" aria-label={c.t('position')}>{clock(c.playhead)}</output>
    {@render tool(
      'media.startHere',
      `${c.t('startHere')} ([)`,
      ArrowLeftFromLine,
      () => c.timeHere('start'),
      !c.cue,
    )}
    {@render tool(
      'media.endHere',
      `${c.t('endHere')} (])`,
      ArrowRightFromLine,
      () => c.timeHere('end'),
      !c.cue,
    )}
    {@render tool('media.zoomOut', c.t('zoomOut'), ZoomOut, () => zoom(2), !wave)}
    {@render tool('media.zoomIn', c.t('zoomIn'), ZoomIn, () => zoom(0.5), !wave)}
    <span class="su-name" title={media.file.name}>{media.file.name}</span>
    {@render tool('media.unlink', c.t('unlinkMedia', { name: media.file.name }), X, () =>
      c.unlink(),
    )}
  </div>
  {#if wave}
    <div class="su-wave" role="group" aria-label={c.t('waveform')} bind:clientWidth={width}>
      <canvas
        bind:this={canvas}
        aria-hidden="true"
        onpointerdown={(event) => {
          if (event.button === 0) c.seek(msAt(event))
        }}
      ></canvas>
      {#each shown as cue (cue.id)}
        {@const current = cue.id === c.current}
        {@const start = current && drag?.edge === 'start' ? drag.ms : cue.start}
        {@const end = current && drag?.edge === 'end' ? drag.ms : cue.end}
        <div
          class="su-span"
          class:su-span-current={current}
          style:left="{(start - from) / scale}px"
          style:width="{Math.max(1, (end - start) / scale)}px"
        >
          {#if current}
            {#each ['start', 'end'] as const as edge (edge)}
              <!-- the Start and End fields do the same from the keyboard -->
              <span
                class="su-edge su-edge-{edge}"
                aria-hidden="true"
                data-su-edge={edge}
                onpointerdown={(event) => {
                  if (event.button !== 0) return
                  event.preventDefault()
                  event.currentTarget.setPointerCapture(event.pointerId)
                  drag = { edge, ms: cue[edge] }
                }}
                onpointermove={(event) => {
                  if (drag) drag = { edge, ms: msAt(event) }
                }}
                onpointerup={drop}
                onpointercancel={() => (drag = undefined)}
              ></span>
            {/each}
          {/if}
        </div>
      {/each}
      <div class="su-playhead" style:left="{(c.playhead - from) / scale}px"></div>
    </div>
  {:else if wave === null}
    <p class="su-no-wave">{c.t('noWaveform')}</p>
  {/if}
</section>

<style>
  .su-media {
    flex: none;
    border-bottom: 1px solid var(--border);
    background: var(--chrome-bg);
  }
  .su-picture {
    position: relative;
    display: flex;
    justify-content: center;
    background: var(--bg-content);
  }
  .su-picture video {
    display: block;
    max-width: 100%;
    height: min(32vh, 320px);
  }
  .su-sound {
    display: none;
  }
  .su-said {
    position: absolute;
    bottom: 8px;
    margin: 0;
    padding: 2px 8px;
    max-width: 90%;
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    text-align: center;
    white-space: pre-line;
  }
  .su-transport {
    display: flex;
    gap: 4px;
    align-items: center;
    min-width: 0;
    padding: 4px 8px;
  }
  .su-clock {
    margin-inline: 4px;
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
  }
  .su-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    text-align: end;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* time runs left to right in every language */
  .su-wave {
    position: relative;
    height: 72px;
    overflow: hidden;
    border-top: 1px solid var(--border);
    direction: ltr;
  }
  .su-wave canvas {
    display: block;
    width: 100%;
    height: 72px;
    color: var(--text-secondary);
    cursor: pointer;
  }
  .su-span {
    position: absolute;
    inset-block: 0;
    background: color-mix(in srgb, var(--accent) 14%, transparent);
    pointer-events: none;
  }
  .su-span-current {
    background: color-mix(in srgb, var(--accent) 30%, transparent);
  }
  .su-edge {
    position: absolute;
    inset-block: 0;
    width: 8px;
    cursor: ew-resize;
    pointer-events: auto;
    touch-action: none;
  }
  .su-edge-start {
    left: -4px;
    border-right: 2px solid var(--accent);
  }
  .su-edge-end {
    right: -4px;
    border-left: 2px solid var(--accent);
  }
  .su-playhead {
    position: absolute;
    inset-block: 0;
    width: 1px;
    background: var(--danger);
    pointer-events: none;
  }
  .su-no-wave {
    margin: 0;
    padding: 4px 12px 8px;
    color: var(--text-secondary);
    font-size: var(--text-sm);
  }
</style>
