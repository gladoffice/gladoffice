<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onDestroy } from 'svelte'
  import { Mic, Play, Square } from 'lucide'
  import { Upload } from '../../../vendor/lucide/icons'
  import { t } from '../../../i18n'
  import { locale } from '../../../i18n/locale.svelte'
  import { mediaAccept } from '../../../media/media'
  import { mediaTypeOf } from '../../../media/import'
  import { previewSound } from '../../../sound/player'
  import type { SfxId } from '@gladoffice/music-core/sfx-ids'
  import { SFX, SOUND_LABELS } from '../../../sound/sounds'
  import { editor } from '../../../store/editorStore.svelte'
  import type { AudioClip } from '../../../types'
  import {
    audioDataUrl,
    clipFromAudio,
    clipFromPiece,
    clipFromSound,
    type AudioLane,
    type ClipRefusal,
    type ClipResult,
  } from '../../../video/clips'
  import { CLIP_MAX_BYTES, videoLength } from '../../../video/model'
  import { toast } from '../../overlays.svelte'
  import Icon from '../../ui/Icon.svelte'
  import {
    canRecordVoice,
    deniedMicrophone,
    openMicrophone,
    recordVoice,
    releaseMicrophone,
    type VoiceTake,
  } from './record'

  /**
   * What the `+` on a video's audio lane opens (docs/spec/video.md, 3. Audio rows): Music
   * the background music picker in its clip mode, Sound effects the built-in sounds and an
   * upload, Voice a recording from the microphone and an upload. Each clip starts at the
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
    onclose: () => void
  } = $props()

  const REFUSALS: Record<ClipRefusal, string> = {
    'too-big': 'An audio clip can be at most 50 MB.',
    'too-many': 'A video holds at most 64 audio clips.',
    'not-audio': 'This file is not audio that can be played.',
    'past-end': 'There is no room after the playhead: a video is at most 30 minutes long.',
  }

  let error = $state('')

  /** add the clip and close, or say why it cannot be added */
  function take(made: ClipResult): boolean {
    if (!made.ok) {
      error = t(REFUSALS[made.reason])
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
    source: { piece?: string; name: string }
    options: { volume: number; loop: boolean }
    seconds: number
  }) {
    const made = clipFromPiece(editor.doc, {
      src: m.src,
      name: m.source.name,
      ...(m.source.piece ? { piece: m.source.piece } : {}),
      seconds: m.seconds,
      volume: m.options.volume,
      loop: m.options.loop,
      at,
      end: videoLength(editor.doc),
    })
    if (made.ok) add(made.clip)
    else toast(t(REFUSALS[made.reason]))
  }

  // ── Sound effects: the built-in sounds by their names in the UI language
  const sounds = $derived.by(() => {
    const lang = locale.current
    return SFX.map((s) => ({ id: s.id as SfxId, label: t(SOUND_LABELS[s.id]) })).sort((a, b) =>
      a.label.localeCompare(b.label, lang),
    )
  })

  // ── Upload (Sound effects and Voice)
  let fileInput = $state<HTMLInputElement>()
  let busy = $state(false)
  async function upload(file: File | undefined) {
    if (!file) return
    error = ''
    const type = mediaTypeOf(file)
    if (type?.kind !== 'audio') return void (error = t(REFUSALS['not-audio']))
    if (file.size > CLIP_MAX_BYTES) return void (error = t(REFUSALS['too-big']))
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
      error = t(REFUSALS['not-audio'])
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
    onRecordStart?.(at)
    const tick = () => {
      if (rec.state !== 'recording' || !takeNow) return
      level = takeNow.level()
      elapsed = performance.now() - rec.since
      frame = requestAnimationFrame(tick)
    }
    tick()
  }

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
    const bytes = new Uint8Array(await blob.arrayBuffer())
    // a recorder's WebM carries no length: the decoded audio's, else the time it ran
    const length = await seconds(bytes).catch(() => wall)
    rec = { state: 'idle' }
    take(
      clipFromAudio(editor.doc, {
        lane,
        name: t('Voice recording'),
        src: audioDataUrl(bytes, blob.type),
        seconds: length || wall,
        at,
      }),
    )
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
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node
      // a recording is never lost to a stray click
      if (panel?.contains(target) || anchor?.contains(target)) return
      if (rec.state === 'idle') onclose()
    }
    addEventListener('keydown', onKey, true)
    addEventListener('pointerdown', onDown, true)
    return () => {
      removeEventListener('keydown', onKey, true)
      removeEventListener('pointerdown', onDown, true)
      if (opener?.isConnected) opener.focus({ preventScroll: true })
    }
  })

  const title = $derived(lane === 'voice' ? t('Add voice') : t('Add a sound effect'))
  const ROW = 'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-ink-100'
</script>

{#if lane === 'music'}
  {#await import('../../dialogs/BackgroundMusicDialog.svelte') then dialog}
    <dialog.default onclip={musicClip} {onclose} />
  {/await}
{:else}
  <div
    bind:this={panel}
    role="dialog"
    aria-modal="false"
    aria-label={title}
    class="artboard-pop fixed z-[80] flex max-h-[min(28rem,calc(100dvh-1rem))] flex-col rounded-xl border border-ink-100 bg-surface p-2 text-sm shadow-xl"
    style:left="{pos.left}px"
    style:top="{pos.top}px"
    style:width="{WIDTH}px"
    data-add-clip-menu={lane}
  >
    <h2 class="px-2 pt-1 pb-2 text-xs font-semibold text-ink-600">{title}</h2>

    {#if lane === 'sfx'}
      <ul class="artboard-scroll min-h-0 flex-1 overflow-y-auto" aria-label={t('Sounds')}>
        {#each sounds as s (s.id)}
          <li class="flex items-center gap-1" data-add-sound={s.id}>
            <button
              type="button"
              class="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-600 hover:bg-ink-100"
              aria-label={t('Play {name}', { name: s.label })}
              title={t('Play sound')}
              data-add-sound-preview
              onclick={() => previewSound(s.id)}
            >
              <Icon icon={Play} size={12} />
            </button>
            <button
              type="button"
              class="{ROW} min-w-0 flex-1 text-left text-ink-800"
              data-add-sound-choose
              onclick={() => take(clipFromSound(editor.doc, s.id, at))}
            >
              <span class="truncate">{s.label}</span>
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <div class="flex flex-col gap-2 px-2 pb-1" data-voice>
        {#if rec.state === 'idle' || rec.state === 'asking'}
          <button
            type="button"
            class="flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-brand-600 px-3 py-2 font-semibold text-on-brand hover:bg-brand-700 disabled:cursor-default"
            disabled={rec.state === 'asking'}
            data-voice-record
            onclick={() => void record()}
          >
            <Icon icon={Mic} size={15} />{t('Record')}
          </button>
          <p class="text-xs text-ink-500">
            {t('Recording starts at the playhead after a count of three.')}
          </p>
        {:else}
          <div class="flex items-center gap-2" aria-live="polite">
            {#if rec.state === 'count'}
              <span class="text-2xl font-bold text-ink-900 tabular-nums" data-voice-count
                >{rec.n}</span
              >
              <span class="text-xs text-ink-500">{t('Get ready…')}</span>
            {:else if rec.state === 'recording'}
              <span class="size-2.5 shrink-0 rounded-full bg-danger" aria-hidden="true"></span>
              <span class="text-ink-800 tabular-nums" data-voice-time>{clock(elapsed)}</span>
              <span class="sr-only">{t('Recording')}</span>
            {:else}
              <span class="text-xs text-ink-500">{t('Working…')}</span>
            {/if}
          </div>
          <div
            class="h-2 overflow-hidden rounded-full bg-ink-100"
            role="meter"
            aria-label={t('Input level')}
            aria-valuemin="0"
            aria-valuemax="100"
            aria-valuenow={Math.round(level * 100)}
            data-voice-level
          >
            <div class="h-full bg-brand-500" style:width="{Math.round(level * 100)}%"></div>
          </div>
          <button
            type="button"
            class="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-ink-200 px-3 py-2 font-semibold text-ink-700 hover:bg-ink-100 disabled:cursor-default"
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
      <p class="px-2 py-1 text-xs text-danger" role="alert" data-add-clip-error>{error}</p>
    {/if}

    <div class="mt-1 border-t border-ink-100 pt-1">
      <button
        type="button"
        class="{ROW} w-full text-ink-700 disabled:cursor-default"
        disabled={busy || rec.state !== 'idle'}
        data-add-clip-upload
        onclick={() => fileInput?.click()}
      >
        <Icon icon={Upload} size={15} />{busy ? t('Working…') : t('Upload audio')}
      </button>
      <input
        bind:this={fileInput}
        type="file"
        class="hidden"
        accept={mediaAccept('audio')}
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
