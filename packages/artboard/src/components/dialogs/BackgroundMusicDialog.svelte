<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onDestroy, untrack } from 'svelte'
  import UnitBox from '@gladoffice/ui/svelte/UnitBox.svelte'
  import { typedUnit } from '../ui/typed-unit'
  import { blobToDataUrl as dataUrl } from '@gladoffice/platform/base64'
  import { LibraryFiles, queryLibrary, type LibraryResult } from '@gladoffice/music-library'
  import { PreviewPlayer } from '@gladoffice/music-library/view'
  import type { MusicDoc } from '@gladoffice/music-core'
  import { openMusicFile } from '@gladoffice/music-core/file'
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
    scoreDataUrl,
    shapeSamples,
    shapesSamples,
    type MusicOptions,
    type MusicSource,
    type MusicTrim,
  } from '../../media/backgroundMusic'
  import { errorToast } from '../overlays.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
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
  let closed = false
  onDestroy(() => {
    closed = true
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
        : pick.music.edited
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
      const stored = (await backgroundMusicScore(record))!
      const score = new TextDecoder().decode(stored)
      // the synthesizer's progress, for the status line (shell.md, Long actions)
      const progressive = { render: (doc: MusicDoc) => player.render(doc, (d) => (done = d)) }
      // a page's stored score is the document's: its bytes through the strict gate (UTF-8,
      // kept sounds checked), as Music opens them
      const { doc } = await openMusicFile(stored)
      const { trim, ...bytes } = await renderMusicClip(doc, o, progressive)
      // the score goes with the music as it is now (docs/spec/video.md, 1, Score snapshot)
      const source = { ...record, score: record.score ?? scoreDataUrl(score), trim }
      return { ...bytes, source, seconds: trim.end - trim.start }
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
      if (closed) return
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
      if (!closed) errorToast(t('The music could not be added.'), error)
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
</script>

<Modal
  open
  onClose={close}
  title={onclip ? t('Add music to the video') : t('Add background music')}
  width={640}
>
  <div class="music-dialog" data-music-dialog>
    <div class="line">
      <input
        type="search"
        class="search-input"
        placeholder={t('Search the music library')}
        aria-label={t('Search the music library')}
        data-music-search
        bind:value={query}
      />
      <button
        type="button"
        class="music-upload"
        data-music-upload
        onclick={() => fileInput?.click()}
      >
        <Icon icon={Upload} size={15} />{t('Upload audio')}
      </button>
      <input
        bind:this={fileInput}
        type="file"
        class="music-file"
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
      class="music-results"
      style:height="clamp(7.5rem, calc(100dvh - 30rem), 14rem)"
      role="listbox"
      aria-label={t('Music library')}
      data-music-results
    >
      {#if loadError}
        <li class="note">{t('The music library could not be loaded.')}</li>
      {:else if !results.length}
        <li class="note">{t('No music found')}</li>
      {/if}
      {#each results as piece (piece.id)}
        {@const selected = chosen?.kind === 'library' && chosen.piece.id === piece.id}
        {@const playing = player.current === piece.id && player.status !== 'idle'}
        <li
          class="piece"
          class:selected
          role="option"
          aria-selected={selected}
          data-music-piece={piece.id}
        >
          <button
            type="button"
            class="preview"
            aria-label={playing ? t('Stop') : t('Play')}
            data-music-preview
            onclick={() => player.toggle(piece.id, () => files.piece(piece.id))}
            onpointerenter={() => player.prepare(piece.id, () => files.piece(piece.id))}
          >
            <Icon icon={playing ? Pause : Play} size={14} />
          </button>
          <button type="button" class="choose" data-music-choose onclick={() => pickLibrary(piece)}>
            <span class="name" title={piece.name}>{piece.name}</span>
            <span class="piece-style" title={piece.styleName}>{piece.styleName}</span>
            <span class="piece-time">{clock(piece.seconds)}</span>
          </button>
        </li>
      {/each}
    </ul>

    {#if chosen}
      {@const name = chosenName(chosen)}
      <div class="music-options" data-music-options>
        <div class="line">
          <span class="name" data-music-chosen title={name}>{name}</span>
          <span class="chosen-time">{clock(duration)}</span>
          {#if upload}
            <audio class="upload-player" controls src={upload.url}></audio>
          {/if}
        </div>
        <div class="options-grid">
          <label class="option-field">
            <span class="option-label">{t('Start')}</span>
            <UnitBox unit="s">
              {#snippet children(unitId)}
                <input
                  class="num artboard-number"
                  type="text"
                  inputmode="decimal"
                  {@attach typedUnit('s')}
                  min="0"
                  step="0.1"
                  data-music-start
                  aria-describedby={unitId}
                  value={+options.start.toFixed(1)}
                  onchange={(e) => set('start', +e.currentTarget.value)}
                />
              {/snippet}
            </UnitBox>
          </label>
          <label class="option-field">
            <span class="option-label">{t('End')}</span>
            <UnitBox unit="s">
              {#snippet children(unitId)}
                <input
                  class="num artboard-number"
                  type="text"
                  inputmode="decimal"
                  {@attach typedUnit('s')}
                  min="0"
                  step="0.1"
                  data-music-end
                  aria-describedby={unitId}
                  value={+options.end.toFixed(1)}
                  onchange={(e) => set('end', +e.currentTarget.value)}
                />
              {/snippet}
            </UnitBox>
          </label>
          <label class="option-field">
            <span class="option-label">{t('Fade in')}</span>
            <UnitBox unit="s">
              {#snippet children(unitId)}
                <input
                  class="num artboard-number"
                  type="text"
                  inputmode="decimal"
                  {@attach typedUnit('s')}
                  min="0"
                  max={MAX_FADE}
                  step="0.5"
                  data-music-fade-in
                  aria-describedby={unitId}
                  value={options.fadeIn}
                  onchange={(e) => set('fadeIn', +e.currentTarget.value)}
                />
              {/snippet}
            </UnitBox>
          </label>
          <label class="option-field">
            <span class="option-label">{t('Fade out')}</span>
            <UnitBox unit="s">
              {#snippet children(unitId)}
                <input
                  class="num artboard-number"
                  type="text"
                  inputmode="decimal"
                  {@attach typedUnit('s')}
                  min="0"
                  max={MAX_FADE}
                  step="0.5"
                  data-music-fade-out
                  aria-describedby={unitId}
                  value={options.fadeOut}
                  onchange={(e) => set('fadeOut', +e.currentTarget.value)}
                />
              {/snippet}
            </UnitBox>
          </label>
          <label class="line">
            <span class="option-label">{t('Volume')}</span>
            <input
              class="music-volume artboard-range"
              type="range"
              min="0"
              max="100"
              data-music-volume
              value={Math.round(options.volume * 100)}
              oninput={(e) => set('volume', +e.currentTarget.value / 100)}
            />
            <span class="volume-value">{Math.round(options.volume * 100)}%</span>
          </label>
          <label class="loop">
            <input
              type="checkbox"
              class="music-loop"
              data-music-loop
              checked={options.loop}
              onchange={(e) => set('loop', e.currentTarget.checked)}
            />
            <span class="option-label">{t('Loop')}</span>
          </label>
        </div>
      </div>
    {:else}
      <p class="hint">
        {t('Choose a piece from the library or upload an audio file.')}
      </p>
    {/if}

    {#if !onclip}
      <p class="start-note">
        {t('The music starts with the page in Present and in the exported site.')}
      </p>
    {/if}
  </div>
  {#snippet footer()}
    <div class="gladoffice-dialog-actions music-actions" data-music-actions>
      <span role="status" class="music-progress" data-music-progress>{progressText}</span>
      <button type="button" onclick={close}>{t('Cancel')}</button>
      <button
        type="button"
        data-music-apply
        disabled={!chosen || busy}
        aria-busy={busy}
        class="gladoffice-dialog-primary"
        onclick={() => void apply()}>{busy ? t('Rendering…') : t('Apply')}</button
      >
    </div>
  {/snippet}
</Modal>

<style>
  .music-dialog {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
  }

  .line {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .search-input {
    min-width: 0;
    flex: 1;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.5rem;
    padding-block: 0.375rem;
    color: var(--color-ink-800);
  }

  .music-upload {
    display: flex;
    cursor: pointer;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    font-weight: 600;
    color: var(--color-ink-600);
  }

  @media (hover: hover) {
    .music-upload:hover {
      background-color: var(--color-ink-100);
    }
  }

  .music-file {
    display: none;
  }

  .music-results {
    overflow-y: auto;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
  }

  .note {
    padding: 0.75rem;
    color: var(--color-ink-500);
  }

  .piece {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--color-ink-100);
    padding-inline: 0.5rem;
    padding-block: 0.375rem;
  }

  .piece:last-child {
    border-bottom-width: 0;
  }

  .selected {
    background-color: var(--color-brand-50);
  }

  .preview {
    display: flex;
    width: 1.75rem;
    height: 1.75rem;
    flex-shrink: 0;
    cursor: pointer;
    align-items: center;
    justify-content: center;
    border-radius: calc(infinity * 1px);
    color: var(--color-ink-600);
  }

  @media (hover: hover) {
    .preview:hover {
      background-color: var(--color-ink-100);
    }
  }

  .choose {
    display: flex;
    min-width: 0;
    flex: 1;
    cursor: pointer;
    align-items: baseline;
    gap: 0.5rem;
    text-align: start;
  }

  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
    color: var(--color-ink-800);
  }

  .piece-style {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-500);
  }

  .piece-time {
    margin-left: auto;
    flex-shrink: 0;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-500);
    font-variant-numeric: tabular-nums;
  }

  .music-options {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding: 0.75rem;
  }

  .chosen-time {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-500);
    font-variant-numeric: tabular-nums;
  }

  .upload-player {
    margin-left: auto;
    height: 2rem;
  }

  .options-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 1rem;
    row-gap: 0.5rem;
  }

  .option-field {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .option-label {
    color: var(--color-ink-700);
  }

  .music-volume {
    min-width: 0;
    flex: 1;
    cursor: pointer;
  }

  .volume-value {
    width: 2.5rem;
    text-align: right;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-500);
    font-variant-numeric: tabular-nums;
  }

  .loop {
    display: flex;
    cursor: pointer;
    align-items: center;
    gap: 0.5rem;
  }

  .music-loop {
    cursor: pointer;
    accent-color: var(--color-brand-600);
  }

  .hint {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-500);
  }

  .start-note {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-400);
  }

  .music-actions {
    align-items: center;
  }

  .music-progress {
    min-width: 0;
    flex: 1;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-500);
    font-variant-numeric: tabular-nums;
  }

  .num {
    width: 5rem;
    text-align: right;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    color: var(--color-ink-800);
  }
</style>
