<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onDestroy, untrack } from 'svelte'
  import { LibraryFiles, queryLibrary, type LibraryResult } from '@gladoffice/music-library'
  import { PreviewPlayer } from '@gladoffice/music-library/view'
  import type { MusicDoc } from '@gladoffice/music-core'
  import { Pause, Play } from 'lucide'
  import { Upload } from '../../vendor/lucide/icons'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { locale } from '../../i18n/locale.svelte'
  import { mediaAccept } from '../../media/media'
  import { mediaTypeOf } from '../../media/import'
  import {
    backgroundMusicElement,
    backgroundMusicScore,
    clampMusicOptions,
    defaultMusicOptions,
    isBackgroundMusic,
    MAX_FADE,
    mp3DataUrl,
    MUSIC_MIME,
    renderMusicClip,
    shapeSamples,
    shapesSamples,
    type MusicOptions,
    type MusicSource,
    type MusicTrim,
  } from '../../media/backgroundMusic'
  import { errorToast } from '../overlays.svelte'
  import Icon from '../ui/Icon.svelte'
  import Modal from '../ui/Modal.svelte'
  import { ui } from '../uiState.svelte'

  /**
   * Add background music (docs/spec/editors.md, Background music): a library piece or an
   * uploaded file, trimmed, faded, at a volume, looping, applied to the page in one step.
   * Loaded on first open (it brings the music library and the synthesizer's Worker).
   * Applying makes a new element, so a score edited in the Music editor (`music.score`,
   * media/linkedMusic.ts) goes with the clip it replaces, unless the page's own music is
   * still the one chosen: the dialog reopens with it when it has a stored `trim`.
   *
   * A video's Music lane (docs/spec/video.md, 3. Audio rows) opens it with `onclip`: Apply
   * hands over the shaped clip instead of adding a page element, and `onclose` closes it.
   */
  let {
    onclip,
    onclose,
  }: {
    onclip?: (clip: {
      src: string
      mimeType: string
      source: MusicSource
      options: MusicOptions
      /** the clip's length after the trim */
      seconds: number
    }) => void
    onclose?: () => void
  } = $props()

  const files = new LibraryFiles()
  const player = new PreviewPlayer()
  onDestroy(() => {
    player.dispose()
    if (upload) URL.revokeObjectURL(upload.url)
  })

  let query = $state('')
  let results = $state.raw<LibraryResult[]>([])
  let loadError = $state(false)
  let searchRun = 0
  $effect(() => {
    const words = query
    const lang = locale.current
    const run = ++searchRun
    const timer = setTimeout(() => {
      queryLibrary(files, lang, { query: words, limit: 40 })
        .then((found) => {
          if (run === searchRun) {
            results = found.pieces
            loadError = false
          }
        })
        .catch(() => {
          if (run === searchRun) loadError = true
        })
    }, 150)
    return () => clearTimeout(timer)
  })

  type Chosen =
    | { kind: 'library'; piece: LibraryResult }
    | { kind: 'upload'; name: string; file: File; buffer: AudioBuffer }
    | { kind: 'current'; music: MusicSource & { trim: MusicTrim } }
  /** the page's own music when the dialog can render it again: a score and its trim; the
   * Music lane adds a clip, so it starts with nothing chosen */
  const current = untrack(() => onclip) ? undefined : editor.page.elements.find(isBackgroundMusic)
  const music = current?.music
  const reopened =
    current && music?.trim && (music.score || music.piece)
      ? { music: { ...music, trim: music.trim }, volume: current.volume ?? 1, loop: !!current.loop }
      : null
  let chosen = $state.raw<Chosen | null>(
    reopened ? { kind: 'current', music: reopened.music } : null,
  )
  let upload = $state.raw<{ url: string } | null>(null)
  const lengthOf = (pick: Chosen) =>
    pick.kind === 'library'
      ? pick.piece.seconds
      : pick.kind === 'upload'
        ? pick.buffer.duration
        : pick.music.trim.length
  const duration = $derived(chosen ? lengthOf(chosen) : 0)
  let options = $state<MusicOptions>(
    reopened
      ? { ...reopened.music.trim, volume: reopened.volume, loop: reopened.loop }
      : defaultMusicOptions(0),
  )
  let busy = $state(false)
  /** the share of the piece rendered so far while Apply renders a score, else null */
  let done = $state<number | null>(null)
  const progressText = $derived(
    busy && done !== null
      ? t('Rendering… {percent}', {
          percent: new Intl.NumberFormat(locale.current, { style: 'percent' }).format(done),
        })
      : '',
  )
  /** the chosen music's name; an edited score says so */
  const chosenName = (pick: Chosen) =>
    pick.kind === 'library'
      ? pick.piece.name
      : pick.kind === 'upload'
        ? pick.name
        : pick.music.score
          ? t('{name} (edited)', { name: pick.music.name })
          : pick.music.name

  function choose(next: Chosen) {
    chosen = next
    options = {
      ...defaultMusicOptions(lengthOf(next)),
      loop: next.kind === 'library' ? true : options.loop,
    }
  }

  function pickLibrary(piece: LibraryResult) {
    if (upload) URL.revokeObjectURL(upload.url)
    upload = null
    choose({ kind: 'library', piece })
  }

  let fileInput = $state<HTMLInputElement>()
  async function pickFile(file: File | undefined) {
    if (!file || !mediaTypeOf(file) || mediaTypeOf(file)?.kind !== 'audio') return
    try {
      const context = new OfflineAudioContext(2, 1, 44_100)
      const buffer = await context.decodeAudioData(await file.arrayBuffer())
      player.stop()
      if (upload) URL.revokeObjectURL(upload.url)
      upload = { url: URL.createObjectURL(file) }
      choose({ kind: 'upload', name: file.name.replace(/\.[^.]+$/, ''), file, buffer })
    } catch (error) {
      errorToast(t('Could not import {name}', { name: file.name }), error)
    }
  }

  /** Changes one option and keeps them all in range. */
  function set<K extends keyof MusicOptions>(key: K, value: MusicOptions[K]) {
    options = clampMusicOptions({ ...options, [key]: value }, duration)
  }

  const dataUrl = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })

  /**
   * The clip's bytes: a score rendered by `renderMusicClip` (the Music tab's Save uses it
   * too), or the file, cut and faded as the options ask; the music record it gets, and its
   * length after the trim.
   */
  async function clip(
    pick: Chosen,
    o: MusicOptions,
  ): Promise<{ src: string; mimeType: string; source: MusicSource; seconds: number }> {
    if (pick.kind !== 'upload') {
      // the page's own music keeps its record (an edited score with it); a piece starts one
      const record: MusicSource =
        pick.kind === 'library' ? { piece: pick.piece.id, name: pick.piece.name } : pick.music
      const score = new TextDecoder().decode((await backgroundMusicScore(record))!)
      // the synthesizer's progress, for the status line (shell.md, Long actions)
      const progressive = { render: (doc: MusicDoc) => player.render(doc, (d) => (done = d)) }
      const { trim, ...bytes } = await renderMusicClip(
        JSON.parse(score) as MusicDoc,
        o,
        progressive,
      )
      return { ...bytes, source: { ...record, trim }, seconds: trim.end - trim.start }
    }
    const source = { name: pick.name }
    if (!shapesSamples(o, pick.buffer.duration))
      return {
        src: await dataUrl(pick.file),
        mimeType: mediaTypeOf(pick.file)!.mime,
        source,
        seconds: pick.buffer.duration,
      }
    const channels = Array.from({ length: pick.buffer.numberOfChannels }, (_, i) =>
      pick.buffer.getChannelData(i),
    )
    return {
      src: await mp3DataUrl(
        shapeSamples(channels, pick.buffer.sampleRate, o),
        pick.buffer.sampleRate,
      ),
      mimeType: MUSIC_MIME,
      source,
      seconds: o.end - o.start,
    }
  }

  async function apply() {
    const pick = chosen
    if (!pick || busy) return
    busy = true
    player.stop()
    try {
      const o = clampMusicOptions(options, duration)
      const { source, seconds, ...bytes } = await clip(pick, o)
      if (onclip) onclip({ ...bytes, source, options: o, seconds })
      else
        editor.setBackgroundMusic(
          backgroundMusicElement({
            ...bytes,
            source,
            options: o,
            pageWidth: editor.doc.width,
            page: editor.page.elements,
          }),
        )
      close()
    } catch (error) {
      errorToast(t('The music could not be added.'), error)
    } finally {
      busy = false
      done = null
    }
  }

  function close() {
    player.stop()
    if (onclose) onclose()
    else ui.dialog = null
  }

  const clock = (s: number) => {
    const whole = Math.max(0, Math.round(s))
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
  }
  const FIELD =
    'w-20 rounded border border-ink-200 bg-surface px-2 py-1 text-right text-sm text-ink-800'
</script>

<Modal
  open
  onClose={close}
  title={onclip ? t('Add music to the video') : t('Add background music')}
  width={640}
>
  <div class="flex flex-col gap-3 text-sm" data-music-dialog>
    <div class="flex items-center gap-2">
      <input
        type="search"
        class="min-w-0 flex-1 rounded border border-ink-200 bg-surface px-2 py-1.5 text-ink-800"
        placeholder={t('Search the music library')}
        aria-label={t('Search the music library')}
        data-music-search
        bind:value={query}
      />
      <button
        type="button"
        class="flex cursor-pointer items-center gap-1.5 rounded-lg border border-ink-200 px-3 py-1.5 font-semibold text-ink-600 hover:bg-ink-100"
        data-music-upload
        onclick={() => fileInput?.click()}
      >
        <Icon icon={Upload} size={15} />{t('Upload audio')}
      </button>
      <input
        bind:this={fileInput}
        type="file"
        class="hidden"
        accept={mediaAccept('audio')}
        data-music-file
        onchange={(e) => {
          const input = e.currentTarget
          void pickFile(input.files?.[0])
          input.value = ''
        }}
      />
    </div>

    <ul
      class="overflow-y-auto rounded border border-ink-200"
      style:height="clamp(7.5rem, calc(100dvh - 30rem), 14rem)"
      role="listbox"
      aria-label={t('Music library')}
      data-music-results
    >
      {#if loadError}
        <li class="p-3 text-ink-500">{t('The music library could not be loaded.')}</li>
      {:else if !results.length}
        <li class="p-3 text-ink-500">{t('No music found')}</li>
      {/if}
      {#each results as piece (piece.id)}
        {@const selected = chosen?.kind === 'library' && chosen.piece.id === piece.id}
        {@const playing = player.current === piece.id && player.status !== 'idle'}
        <li
          class="flex items-center gap-2 border-b border-ink-100 px-2 py-1.5 last:border-b-0 {selected
            ? 'bg-brand-50'
            : ''}"
          role="option"
          aria-selected={selected}
          data-music-piece={piece.id}
        >
          <button
            type="button"
            class="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-600 hover:bg-ink-100"
            aria-label={playing ? t('Stop') : t('Play')}
            data-music-preview
            onclick={() => player.toggle(piece.id, () => files.piece(piece.id))}
            onpointerenter={() => player.prepare(piece.id, () => files.piece(piece.id))}
          >
            <Icon icon={playing ? Pause : Play} size={14} />
          </button>
          <button
            type="button"
            class="flex min-w-0 flex-1 cursor-pointer items-baseline gap-2 text-left"
            data-music-choose
            onclick={() => pickLibrary(piece)}
          >
            <span class="truncate font-semibold text-ink-800">{piece.name}</span>
            <span class="truncate text-xs text-ink-500">{piece.styleName}</span>
            <span class="ml-auto shrink-0 text-xs text-ink-500 tabular-nums"
              >{clock(piece.seconds)}</span
            >
          </button>
        </li>
      {/each}
    </ul>

    {#if chosen}
      <div class="flex flex-col gap-2 rounded border border-ink-200 p-3" data-music-options>
        <div class="flex items-center gap-2">
          <span class="truncate font-semibold text-ink-800" data-music-chosen
            >{chosenName(chosen)}</span
          >
          <span class="text-xs text-ink-500 tabular-nums">{clock(duration)}</span>
          {#if upload}
            <audio class="ml-auto h-8" controls src={upload.url}></audio>
          {/if}
        </div>
        <div class="grid grid-cols-2 gap-x-4 gap-y-2">
          <label class="flex items-center justify-between gap-2">
            <span class="text-ink-700">{t('Start (s)')}</span>
            <input
              class={FIELD}
              type="number"
              min="0"
              step="0.1"
              data-music-start
              value={+options.start.toFixed(1)}
              onchange={(e) => set('start', +e.currentTarget.value)}
            />
          </label>
          <label class="flex items-center justify-between gap-2">
            <span class="text-ink-700">{t('End (s)')}</span>
            <input
              class={FIELD}
              type="number"
              min="0"
              step="0.1"
              data-music-end
              value={+options.end.toFixed(1)}
              onchange={(e) => set('end', +e.currentTarget.value)}
            />
          </label>
          <label class="flex items-center justify-between gap-2">
            <span class="text-ink-700">{t('Fade in (s)')}</span>
            <input
              class={FIELD}
              type="number"
              min="0"
              max={MAX_FADE}
              step="0.5"
              data-music-fade-in
              value={options.fadeIn}
              onchange={(e) => set('fadeIn', +e.currentTarget.value)}
            />
          </label>
          <label class="flex items-center justify-between gap-2">
            <span class="text-ink-700">{t('Fade out (s)')}</span>
            <input
              class={FIELD}
              type="number"
              min="0"
              max={MAX_FADE}
              step="0.5"
              data-music-fade-out
              value={options.fadeOut}
              onchange={(e) => set('fadeOut', +e.currentTarget.value)}
            />
          </label>
          <label class="flex items-center gap-2">
            <span class="text-ink-700">{t('Volume')}</span>
            <input
              class="min-w-0 flex-1 cursor-pointer accent-brand-600"
              type="range"
              min="0"
              max="100"
              data-music-volume
              value={Math.round(options.volume * 100)}
              oninput={(e) => set('volume', +e.currentTarget.value / 100)}
            />
            <span class="w-10 text-right text-xs text-ink-500 tabular-nums"
              >{Math.round(options.volume * 100)}%</span
            >
          </label>
          <label class="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              class="cursor-pointer accent-brand-600"
              data-music-loop
              checked={options.loop}
              onchange={(e) => set('loop', e.currentTarget.checked)}
            />
            <span class="text-ink-700">{t('Loop')}</span>
          </label>
        </div>
      </div>
    {:else}
      <p class="text-xs text-ink-500">
        {t('Choose a piece from the library or upload an audio file.')}
      </p>
    {/if}

    {#if !onclip}
      <p class="text-xs text-ink-400">
        {t('The music starts with the page in Present and in the exported site.')}
      </p>
    {/if}
  </div>
  {#snippet footer()}
    <div class="flex items-center justify-end gap-2 text-sm" data-music-actions>
      <span role="status" class="min-w-0 flex-1 text-xs text-ink-500 tabular-nums" data-music-progress
        >{progressText}</span
      >
      <button
        type="button"
        class="cursor-pointer rounded-lg px-3 py-1.5 text-ink-600 hover:bg-ink-100"
        onclick={close}>{t('Cancel')}</button
      >
      <button
        type="button"
        data-music-apply
        disabled={!chosen || busy}
        aria-busy={busy}
        class="cursor-pointer rounded-lg bg-brand-600 px-3 py-1.5 font-semibold text-on-brand hover:bg-brand-700"
        onclick={() => void apply()}>{busy ? t('Rendering…') : t('Apply')}</button
      >
    </div>
  {/snippet}
</Modal>
