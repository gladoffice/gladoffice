<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onDestroy, untrack } from 'svelte'
  import { AudioLines, Mic, Play, Speech, Square } from 'lucide'
  import { Upload } from '../../../vendor/lucide/icons'
  import { t } from '../../../i18n'
  import { mediaAccept } from '../../../media/media'
  import { GLADSOUND_ACCEPT, renderedSound } from '../../../media/gladsound'
  import { mediaTypeOf } from '../../../media/import'
  import { previewSound } from '../../../sound/player'
  import type { SfxId } from '@gladoffice/music-core/sfx-ids'
  import { soundMenu } from '../../../sound/menu.svelte'
  import { editor } from '../../../store/editorStore.svelte'
  import type { AudioClip } from '../../../types'
  import {
    audioDataUrl,
    CLIP_REFUSALS,
    clipFromAudio,
    clipFromPiece,
    clipFromSound,
    type AudioLane,
    type ClipResult,
  } from '../../../video/clips'
  import { CLIP_MAX_BYTES, videoLength } from '../../../video/model'
  import LazyPart from '../../LazyPart.svelte'
  import { lazyParts } from '../../lazy-parts'
  import { overlays, toast } from '../../overlays.svelte'
  import { ui } from '../../uiState.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { onPressOutside } from '@gladoffice/ui/popover-dismiss'
  import {
    canRecordVoice,
    deniedMicrophone,
    openMicrophone,
    recordVoice,
    releaseMicrophone,
    type VoiceTake,
  } from './record'
  import { generateNarration } from './narrate'

  /**
   * What the `+` on a video's audio lane opens (docs/spec/video.md, 3. Audio rows): Music
   * the background music picker in its clip mode, Sound effects the common built-in sounds, the sound
   * library and an upload, Voice a recording from the microphone, an upload and narration
   * from text (./narrate.ts, which adds its clip and captions itself). Each clip starts at the
   * playhead `at` (ms on the video's clock) and goes to `add`, the timeline's one undo step.
   * Mounted by `openAddClip` (./open.ts) on use.
   */
  let {
    lane,
    at,
    add,
    anchor,
    onRecordStart,
    onRecordStop,
    onRefused,
    onBusy,
    onlibrary,
    onclose,
  }: {
    lane: AudioLane
    at: number
    add: (clip: AudioClip) => void
    /** the lane's `+` button: the popover opens next to it */
    anchor?: HTMLElement
    /** the recording started at `at`: the timeline plays the video muted from there */
    onRecordStart?: (at: number) => void
    /** the recording stopped */
    onRecordStop?: () => void
    /** a recording the video cannot take, offered as a file */
    onRefused?: (take: Blob, name: string) => Promise<void>
    /** a recording runs, in words, until the function given back */
    onBusy?: (message: string) => () => void
    /** Sound effects: open the host's sound effects library to insert (none without it) */
    onlibrary?: () => void
    onclose: () => void
  } = $props()

  let error = $state('')

  /** add the clip and close, or say why it cannot be added */
  function take(made: ClipResult): boolean {
    if (!made.ok) {
      error = t(CLIP_REFUSALS[made.reason])
      return false
    }
    add(made.clip)
    onclose()
    return true
  }

  // ── Music: the background music picker, adding a clip on the Music lane
  function musicClip(m: {
    src: string
    mimeType: string
    source: { piece?: string; name: string; score?: string }
    options: { volume: number; loop: boolean; start: number }
    seconds: number
  }) {
    const made = clipFromPiece(editor.doc, {
      src: m.src,
      name: m.source.name,
      ...(m.source.piece ? { piece: m.source.piece } : {}),
      ...(m.source.piece && m.source.score ? { score: m.source.score } : {}),
      seconds: m.seconds,
      volume: m.options.volume,
      loop: m.options.loop,
      // the piece is rendered from its start trim: the beat grid counts from the piece's start
      pieceStart: m.options.start * 1000,
      at,
      end: videoLength(editor.doc),
    })
    if (made.ok) add(made.clip)
    else toast(t(CLIP_REFUSALS[made.reason]))
  }

  // ── Sound effects: the common built-in sounds and the document's own
  const menu = soundMenu()
  let choice = 0
  /** adds the sound once the list with its length is there; the last of several clicks counts */
  async function choose(id: SfxId, name: string) {
    const mine = ++choice
    error = ''
    const list = await import('@gladoffice/music-core/sfx-list').catch(() => undefined)
    if (closed || mine !== choice) return
    if (list) take(clipFromSound(editor.doc, list.sfxInfo(id), at))
    else error = t('Could not import {name}', { name })
  }

  // ── Upload (Sound effects and Voice)
  let fileInput = $state<HTMLInputElement>()
  let busy = $state(false)
  async function upload(chosen: File | undefined) {
    if (!chosen) return
    error = ''
    const file = await renderedSound(chosen).catch(() => undefined)
    if (!file) return void (error = t(CLIP_REFUSALS['not-audio']))
    const type = mediaTypeOf(file)
    if (type?.kind !== 'audio') return void (error = t(CLIP_REFUSALS['not-audio']))
    if (file.size > CLIP_MAX_BYTES) return void (error = t(CLIP_REFUSALS['too-big']))
    busy = true
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      take(
        clipFromAudio(editor.doc, {
          lane,
          name: file.name.replace(/\.[^.]+$/, ''),
          src: audioDataUrl(bytes, type.mime),
          seconds: await seconds(bytes),
          at,
        }),
      )
    } catch {
      error = t(CLIP_REFUSALS['not-audio'])
    } finally {
      busy = false
    }
  }

  /** the audio's length in seconds (0 when it cannot be decoded) */
  async function seconds(bytes: Uint8Array): Promise<number> {
    const context = new OfflineAudioContext(1, 1, 44_100)
    const buffer = await context.decodeAudioData(bytes.slice().buffer)
    return buffer.duration
  }

  // ── Voice: Record (the microphone asked for only now), a 3-2-1 count-in, the take
  type Rec =
    | { state: 'idle' }
    | { state: 'asking' }
    | { state: 'count'; n: number }
    | { state: 'recording'; since: number }
    | { state: 'saving' }
  let rec = $state<Rec>({ state: 'idle' })
  let level = $state(0)
  let elapsed = $state(0)
  let stream: MediaStream | null = null
  let takeNow: VoiceTake | null = null
  let timer: ReturnType<typeof setInterval> | undefined
  let frame = 0
  let closed = false

  async function record() {
    error = ''
    if (!canRecordVoice()) return void (error = t('This browser cannot record audio.'))
    rec = { state: 'asking' }
    try {
      stream = await openMicrophone()
      // closed while the browser asked: the microphone goes off again at once
      if (closed) return void releaseMicrophone(stream)
    } catch (e) {
      rec = { state: 'idle' }
      error = deniedMicrophone(e)
        ? t('Microphone access was denied. Allow it in the browser to record.')
        : t('The microphone could not be used.')
      return
    }
    rec = { state: 'count', n: 3 }
    timer = setInterval(() => {
      if (rec.state !== 'count') return
      if (rec.n > 1) rec = { state: 'count', n: rec.n - 1 }
      else {
        clearInterval(timer)
        begin()
      }
    }, 1000)
  }

  function begin() {
    if (!stream) return
    try {
      takeNow = recordVoice(stream)
    } catch {
      releaseMicrophone(stream)
      stream = null
      rec = { state: 'idle' }
      error = t('The microphone could not be used.')
      return
    }
    rec = { state: 'recording', since: performance.now() }
    // a microphone that disappears ends the recording as Stop does
    const recording = takeNow
    void recording.done.then(() => {
      if (recording === takeNow) return stop()
    })
    onRecordStart?.(at)
  }
  const taking = $derived(rec.state === 'recording' || rec.state === 'saving')
  $effect(() => (taking ? onBusy?.(t('Recording')) : undefined))
  // the meter and the clock run while recording in front; behind, the take records on
  // (docs/spec/shell.md, Background tabs rest)
  $effect(() => {
    if (rec.state !== 'recording' || !ui.front) return
    const since = rec.since
    const tick = () => {
      if (!takeNow) return
      level = takeNow.level()
      elapsed = performance.now() - since
      frame = requestAnimationFrame(tick)
    }
    untrack(tick)
    return () => cancelAnimationFrame(frame)
  })

  async function stop() {
    if (rec.state === 'count') {
      // stopped during the count-in: nothing was recorded
      cancel()
      return
    }
    if (rec.state !== 'recording' || !takeNow) return
    const wall = (performance.now() - rec.since) / 1000
    rec = { state: 'saving' }
    cancelAnimationFrame(frame)
    onRecordStop?.()
    takeNow.stop()
    const blob = await takeNow.done
    takeNow = null
    stream = null
    level = 0
    if (!blob) {
      rec = { state: 'idle' }
      error = t('Nothing was recorded.')
      return
    }
    const name = t('Voice recording')
    let made: ClipResult = { ok: false, reason: 'too-big' }
    if (blob.size <= CLIP_MAX_BYTES) {
      const bytes = new Uint8Array(await blob.arrayBuffer())
      // a recorder's WebM carries no length: the decoded audio's, else the time it ran
      const length = await seconds(bytes).catch(() => wall)
      const src = audioDataUrl(bytes, blob.type)
      made = clipFromAudio(editor.doc, { lane, name, src, seconds: length || wall, at })
    }
    if (!take(made)) {
      const ext = /mp4/.test(blob.type) ? 'm4a' : /ogg/.test(blob.type) ? 'ogg' : 'webm'
      await onRefused?.(blob, `${name}.${ext}`)
    }
    rec = { state: 'idle' }
  }

  /** end everything without keeping a take */
  function cancel() {
    clearInterval(timer)
    cancelAnimationFrame(frame)
    if (rec.state === 'recording') onRecordStop?.()
    takeNow?.stop()
    takeNow = null
    if (stream) releaseMicrophone(stream)
    stream = null
    rec = { state: 'idle' }
  }
  onDestroy(() => {
    closed = true
    cancel()
  })

  const clock = (ms: number) => {
    const s = Math.max(0, ms / 1000)
    return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`
  }

  // ── the popover: next to the `+` (above when there is no room below), a focus trap
  let panel = $state<HTMLElement>()
  let pos = $state({ left: 16, top: 16 })
  const WIDTH = 288
  $effect(() => {
    if (lane === 'music' || !panel) return
    const place = () => {
      const a = anchor?.getBoundingClientRect()
      const p = panel!.getBoundingClientRect()
      if (!a) return void (pos = { left: (innerWidth - WIDTH) / 2, top: 64 })
      const left = Math.max(8, Math.min(a.left, innerWidth - WIDTH - 8))
      let top = a.bottom + 8
      if (top + p.height > innerHeight - 8) top = Math.max(8, a.top - p.height - 8)
      pos = { left, top }
    }
    place()
    addEventListener('resize', place)
    return () => removeEventListener('resize', place)
  })

  $effect(() => {
    if (lane === 'music' || !panel) return
    const opener = document.activeElement as HTMLElement | null
    panel.querySelector<HTMLElement>('button, input')?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => {
      // the dialog that offers a refused take again has the keys
      if (overlays.dialog) return
      if (e.key === 'Escape') {
        e.stopPropagation()
        e.preventDefault()
        // Esc during a recording stops it and keeps the take
        if (rec.state === 'recording') void stop()
        else if (rec.state !== 'saving') onclose()
        return
      }
      if (e.key !== 'Tab' || !panel) return
      const items = [
        ...panel.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([type=file])'),
      ]
      const first = items[0]
      const last = items[items.length - 1]
      if (!first || !last) return
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      } else if (!panel.contains(document.activeElement)) {
        e.preventDefault()
        first.focus()
      }
    }
    addEventListener('keydown', onKey, true)
    // a recording is never lost to a stray click
    const offPress = onPressOutside(
      () => [panel, anchor],
      () => {
        if (rec.state === 'idle') onclose()
      },
    )
    return () => {
      removeEventListener('keydown', onKey, true)
      offPress()
      if (opener?.isConnected) opener.focus({ preventScroll: true })
    }
  })

  const title = $derived(lane === 'voice' ? t('Add voice') : t('Add a sound effect'))
</script>

{#if lane === 'music'}
  <LazyPart part={lazyParts.backgroundMusic} onfail={onclose} onclip={musicClip} {onclose} />
{:else}
  <div
    bind:this={panel}
    role="dialog"
    aria-modal="false"
    aria-label={title}
    class="artboard-pop add-clip-menu"
    style:left="{pos.left}px"
    style:top="{pos.top}px"
    style:width="{WIDTH}px"
    data-add-clip-menu={lane}
  >
    <h2 class="menu-title">{title}</h2>

    {#if lane === 'sfx'}
      <ul class="artboard-scroll sound-list" aria-label={t('Sounds')}>
        {#each menu.sounds as s (s.id)}
          <li class="sound" data-add-sound={s.id}>
            <button
              type="button"
              class="sound-preview"
              aria-label={t('Play {name}', { name: s.label })}
              title={t('Play sound')}
              data-add-sound-preview
              onclick={() => previewSound(s.id)}
            >
              <Icon icon={Play} size={12} />
            </button>
            <button
              type="button"
              class="menu-row sound-choose"
              data-add-sound-choose
              onclick={() => void choose(s.id, s.label)}
            >
              <span class="sound-name">{s.label}</span>
            </button>
          </li>
        {/each}
      </ul>
      {#if onlibrary}
        <button
          type="button"
          class="menu-row library"
          data-command="video.audio.Sound effects library"
          onclick={() => {
            onlibrary()
            onclose()
          }}
        >
          <Icon icon={AudioLines} size={15} />{t('Sound library')}
        </button>
      {/if}
    {:else}
      <div class="voice" data-voice>
        {#if rec.state === 'idle' || rec.state === 'asking'}
          <button
            type="button"
            class="voice-record"
            disabled={rec.state === 'asking'}
            data-voice-record
            onclick={() => void record()}
          >
            <Icon icon={Mic} size={15} />{t('Record')}
          </button>
          <p class="voice-text">
            {t('Recording starts at the playhead after a count of three.')}
          </p>
        {:else}
          <div class="voice-row" aria-live="polite">
            {#if rec.state === 'count'}
              <span class="voice-count" data-voice-count>{rec.n}</span>
              <span class="voice-text">{t('Get ready…')}</span>
            {:else if rec.state === 'recording'}
              <span class="rec-dot" aria-hidden="true"></span>
              <span class="voice-time" data-voice-time>{clock(elapsed)}</span>
              <span class="rec-label">{t('Recording')}</span>
            {:else}
              <span class="voice-text">{t('Working…')}</span>
            {/if}
          </div>
          <div
            class="voice-level"
            role="meter"
            aria-label={t('Input level')}
            aria-valuemin="0"
            aria-valuemax="100"
            aria-valuenow={Math.round(level * 100)}
            data-voice-level
          >
            <div class="level-fill" style:width="{Math.round(level * 100)}%"></div>
          </div>
          <button
            type="button"
            class="voice-stop"
            disabled={rec.state === 'saving'}
            data-voice-stop
            onclick={() => void stop()}
          >
            <Icon icon={Square} size={14} />{t('Stop')}
          </button>
        {/if}
      </div>
    {/if}

    {#if error}
      <p class="add-clip-error" role="alert" data-add-clip-error>{error}</p>
    {/if}

    <div class="menu-foot">
      <button
        type="button"
        class="menu-row upload"
        disabled={busy || rec.state !== 'idle'}
        data-add-clip-upload
        onclick={() => fileInput?.click()}
      >
        <Icon icon={Upload} size={15} />{busy ? t('Working…') : t('Upload audio')}
      </button>
      {#if lane === 'voice'}
        <button
          type="button"
          class="menu-row narration"
          disabled={busy || rec.state !== 'idle'}
          data-voice-narration
          onclick={() => {
            onclose()
            void generateNarration({ at, ...(anchor ? { target: anchor } : {}) })
          }}
        >
          <Icon icon={Speech} size={15} />{t('Generate narration from text…')}
        </button>
      {/if}
      <input
        bind:this={fileInput}
        type="file"
        class="file-input"
        accept={`${mediaAccept('audio')},${GLADSOUND_ACCEPT}`}
        data-add-clip-file
        onchange={(e) => {
          const input = e.currentTarget
          void upload(input.files?.[0])
          input.value = ''
        }}
      />
    </div>
  </div>
{/if}

<style>
  .add-clip-menu {
    position: fixed;
    z-index: 80;
    display: flex;
    max-height: min(28rem, calc(100dvh - 1rem));
    flex-direction: column;
    border-radius: 8px;
    border: 1px solid var(--ab-border);
    background-color: var(--color-surface);
    padding: 0.5rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    box-shadow: var(--ab-shadow-menu);
  }

  .menu-title {
    padding-inline: 0.5rem;
    padding-top: 0.25rem;
    padding-bottom: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-600);
  }

  .sound-list {
    min-height: 0;
    flex: 1;
    overflow-y: auto;
  }

  .sound {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  .sound-preview {
    display: flex;
    width: 1.75rem;
    height: 1.75rem;
    flex-shrink: 0;
    cursor: pointer;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    color: var(--color-ink-600);
  }

  @media (hover: hover) {
    .sound-preview:hover {
      background-color: var(--color-ink-100);
    }
  }

  .sound-choose {
    min-width: 0;
    flex: 1;
    text-align: start;
    color: var(--color-ink-800);
  }

  .sound-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .voice {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding-inline: 0.5rem;
    padding-bottom: 0.25rem;
  }

  .voice-record {
    display: flex;
    cursor: pointer;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    border-radius: 0.5rem;
    background-color: var(--color-brand-600);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-weight: 600;
    color: var(--color-on-brand);
  }

  @media (hover: hover) {
    .voice-record:hover {
      background-color: var(--color-brand-700);
    }
  }

  .voice-text {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-500);
  }

  .voice-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .voice-count {
    font-size: 1.5rem;
    line-height: calc(2 / 1.5);
    font-weight: 700;
    color: var(--color-ink-900);
    font-variant-numeric: tabular-nums;
  }

  .rec-dot {
    width: 0.625rem;
    height: 0.625rem;
    flex-shrink: 0;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-danger);
  }

  .voice-time {
    color: var(--color-ink-800);
    font-variant-numeric: tabular-nums;
  }

  .rec-label {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border-width: 0;
  }

  .voice-level {
    height: 0.5rem;
    overflow: hidden;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-ink-100);
  }

  .level-fill {
    height: 100%;
    background-color: var(--color-brand-500);
  }

  .voice-stop {
    display: flex;
    cursor: pointer;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-weight: 600;
    color: var(--color-ink-700);
  }

  @media (hover: hover) {
    .voice-stop:hover {
      background-color: var(--color-ink-100);
    }
  }

  .add-clip-error {
    padding-inline: 0.5rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-danger);
  }

  .menu-foot {
    margin-top: 0.25rem;
    border-top-style: solid;
    border-top-width: 1px;
    border-color: var(--color-ink-100);
    padding-top: 0.25rem;
  }

  .upload,
  .narration,
  .library {
    width: 100%;
    color: var(--color-ink-700);
  }

  .file-input {
    display: none;
  }

  .menu-row {
    display: flex;
    cursor: pointer;
    align-items: center;
    gap: 0.5rem;
    border-radius: 0.375rem;
    padding-inline: 0.5rem;
    padding-block: 0.375rem;
  }

  @media (hover: hover) {
    .menu-row:hover {
      background-color: var(--color-ink-100);
    }
  }
</style>
