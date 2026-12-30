<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import FileMenu, { type FileMenuItem } from '@gladoffice/ui/FileMenu.svelte'
  import QuickAccess from '@gladoffice/ui/QuickAccess.svelte'
  import LibraryButton from '@gladoffice/ui/svelte/LibraryButton.svelte'
  import { lazyPart } from '@gladoffice/ui/svelte/lazy-part'
  import { showToast } from '@gladoffice/ui/toast-bus'
  import { REFERENCE_ACCEPT } from './formats'
  import LazySelect from '@gladoffice/ui/svelte/LazySelect.svelte'
  import { menuBarStyles } from '@gladoffice/ui/menu-bar-styles'
  import type { Params } from '@gladoffice/i18n'
  import { BPM_RANGE } from '@gladoffice/music-core'
  import { LIBRARY_ICON } from './music-library-icon'
  import { MP3_EXPORT_ENABLED, type AudioFormat } from './audio-formats'
  import {
    readRecordGrid,
    writeRecordGrid,
    type MetronomeSettings,
    type RecordGrid,
  } from './metronome'
  import type { ChordPreview } from './suggest'
  import type { MusicController } from './controller.svelte'
  import type { Player } from './player.svelte'
  import type { MusicKey } from './strings'

  /** The editor's File row (docs/spec/music.md, Editor wiring): File, quick access, view, transport, marks, bars. */
  let {
    controller,
    player,
    t,
    lang,
    onOpen,
    onSave,
    onSaveAs,
    unsaved,
    onExport,
    onImport,
    audioFormats,
    onOpenExample,
    accompaniment,
    onAccompaniment,
    musicLibrary,
    openMusicLibrary,
    // eslint-disable-next-line no-useless-assignment -- The toolbar clears the parent's hint.
    hint = $bindable(),
    listening = $bindable(),
    looping,
    now,
    clock,
    togglePlay,
    toggleLoop,
    seek,
    scrubKey,
    metronome,
    setMetronome,
    setTempo,
    panelTab = $bindable(),
    // eslint-disable-next-line no-useless-assignment -- The toolbar toggles the parent panel sheet.
    panelSheet = $bindable(),
    currentBar,
    openSelectedChord,
    editBar,
    barMenu,
    canSuggest,
    suggestion = $bindable(),
    suggest,
    editable,
    transposeAt = $bindable(),
  }: {
    controller: MusicController
    player: Player
    t: (key: MusicKey, params?: Params) => string
    lang: string
    onOpen: () => void
    onSave: () => void
    onSaveAs: () => void
    unsaved: boolean
    onExport: (format: string, bits?: 16 | 24, stems?: { muted: boolean }) => Promise<void>
    onImport: () => Promise<void>
    audioFormats: AudioFormat[]
    onOpenExample: () => Promise<void>
    accompaniment: boolean
    onAccompaniment: (show: boolean) => void
    musicLibrary: { href: string; open: () => void } | undefined
    openMusicLibrary: (event: MouseEvent) => void
    hint: { track: string } | null
    listening: boolean
    looping: boolean
    now: number
    clock: (seconds: number) => string
    togglePlay: () => void
    toggleLoop: () => void
    seek: (seconds: number) => void
    scrubKey: (event: KeyboardEvent) => void
    metronome: MetronomeSettings
    setMetronome: (next: MetronomeSettings) => void
    setTempo: (field: HTMLInputElement) => void
    panelTab: 'tracks' | 'master' | 'song' | 'marks'
    panelSheet: boolean
    currentBar: { section: string; bar: number } | null
    openSelectedChord: () => void
    editBar: (op: 'addBar' | 'duplicateBar' | 'deleteBar') => void
    /** the bar menu (right-click): its rows' label keys, and opening it on the selected bar */
    barMenu: { keys: readonly MusicKey[]; open: () => void }
    canSuggest: boolean
    suggestion: ChordPreview | null
    suggest: () => void
    editable: boolean
    transposeAt: { x: number; y: number } | null
  } = $props()

  /**
   * File's own rows (docs/spec/music.md, Editor wiring), each with its `data-command`; the
   * command search lists the Export submenu's rows from here (docs/spec/command-search.md).
   */
  let recordGrid = $state(readRecordGrid())
  /** the File row, whose editor the command search reads */
  let row = $state<HTMLElement>()
  // Record melody (docs/spec/music/hum.md): shown where a microphone can be opened (checked
  // here inline: the first open loads no hum or microphone module), its dialog, capture and
  // analysis loaded on the first press
  const canHum =
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices?.getUserMedia &&
    typeof AudioContext !== 'undefined'
  // Melody from audio file (hum.md, From an audio file): wherever the browser decodes audio
  const canDecode = typeof OfflineAudioContext !== 'undefined'
  const humRecord = lazyPart(() => import('./hum/HumRecord.svelte'))
  type HumAt = {
    x: number
    y: number
    target: ReturnType<MusicController['recordTarget']>
    file?: File
  }
  let humAt = $state<HumAt | null>(null)
  let audioPicker = $state<HTMLInputElement>()
  /** where a picked file goes, taken when the button was pressed */
  let picking: HumAt | null = null
  /** the press of Record melody or Melody from audio file: playback stops, the target is taken */
  function humPress(event: MouseEvent): HumAt {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
    if (player.playing) player.pause()
    return { x: box.left, y: box.bottom, target: controller.recordTarget() }
  }

  // Export › Stems (interchange.md, Stems): its dialog, on the first use
  const stemsDialog = lazyPart(() => import('./StemsDialog.svelte'))
  let stemsAt = $state<{ x: number; y: number } | null>(null)

  let referenceInput = $state<HTMLInputElement>()
  function addReference() {
    const file = referenceInput?.files?.[0]
    if (referenceInput) referenceInput.value = ''
    if (file)
      import('./reference/recording')
        .then(({ takeFile }) => takeFile(controller, file))
        .catch((error: unknown) =>
          showToast(error instanceof Error ? error.message : String(error), 'error', error),
        )
  }

  const fileItems: FileMenuItem[] = $derived([
    {
      label: t('importScore'),
      command: 'music.importScore',
      separatorBefore: true,
      onSelect: () => void onImport(),
    },
    // the reference recording (docs/spec/music/reference.md): picked here, the rest on use
    {
      label: t(controller.doc.reference ? 'replaceReference' : 'addReference'),
      command: 'music.addReference',
      disabled: !editable,
      onSelect: () => referenceInput?.click(),
    },
    // File › Export ▸: the shared menu's one submenu level (docs/spec/music.md, Editor wiring)
    {
      label: t('exportGroup'),
      command: 'music.exportGroup',
      onSelect: () => {},
      children: [
        {
          label: t('exportMusicXml'),
          command: 'music.exportMusicXml',
          onSelect: () => void onExport('musicxml'),
        },
        {
          label: t('exportMidi'),
          command: 'music.exportMidi',
          onSelect: () => void onExport('mid'),
        },
        { label: t('exportAbc'), command: 'music.exportAbc', onSelect: () => void onExport('abc') },
        {
          label: t('exportWav16Item'),
          command: 'music.exportWav16Item',
          onSelect: () => void onExport('wav', 16),
        },
        {
          label: t('exportWav24Item'),
          command: 'music.exportWav24Item',
          onSelect: () => void onExport('wav', 24),
        },
        // a compressed format this browser cannot encode is left out (owner, 2026-10-27)
        ...(MP3_EXPORT_ENABLED && audioFormats.includes('mp3')
          ? [
              {
                label: t('exportMp3'),
                command: 'music.exportMp3',
                onSelect: () => void onExport('mp3'),
              },
            ]
          : []),
        ...(audioFormats.includes('ogg')
          ? [
              {
                label: t('exportOgg'),
                command: 'music.exportOgg',
                onSelect: () => void onExport('ogg'),
              },
            ]
          : []),
        ...(audioFormats.includes('m4a')
          ? [
              {
                label: t('exportM4a'),
                command: 'music.exportM4a',
                onSelect: () => void onExport('m4a'),
              },
            ]
          : []),
        ...(audioFormats.includes('flac')
          ? [
              {
                label: t('exportFlac'),
                command: 'music.exportFlac',
                onSelect: () => void onExport('flac'),
              },
            ]
          : []),
        {
          label: t('exportStems'),
          command: 'music.exportStems',
          onSelect: () => {
            const box = row!.getBoundingClientRect()
            stemsAt = { x: box.left, y: box.bottom }
          },
        },
        { label: t('exportPdf'), command: 'music.exportPdf', onSelect: () => void onExport('pdf') },
        { label: t('exportSvg'), command: 'music.exportSvg', onSelect: () => void onExport('svg') },
        { label: t('exportPng'), command: 'music.exportPng', onSelect: () => void onExport('png') },
        // the score PDF and images follow the score's own accompaniment toggle
        {
          label: t('exportAccompaniment'),
          command: 'music.exportAccompaniment',
          checked: accompaniment,
          onSelect: () => onAccompaniment(!accompaniment),
        },
        // what an audio export writes of the reference recording (music/reference.md, Export)
        ...(controller.doc.reference
          ? (
              [
                ['score', 'exportScoreOnly'],
                ['both', 'exportScoreReference'],
                ['reference', 'exportReferenceOnly'],
              ] as const
            ).map(([mix, key], i) => ({
              label: t(key),
              command: `music.${key}`,
              checked: player.referenceMix === mix,
              separatorBefore: i === 0,
              onSelect: () => (player.referenceMix = mix),
            }))
          : []),
      ],
    },
    {
      label: t('openExample'),
      command: 'music.openExample',
      separatorBefore: true,
      onSelect: () => void onOpenExample(),
    },
    ...(musicLibrary
      ? [
          {
            label: t('musicLibrary'),
            command: 'music.musicLibrary',
            href: musicLibrary.href,
            onSelect: musicLibrary.open,
          },
        ]
      : []),
  ])
</script>

<div class="music-toolbar gladoffice-file-row" bind:this={row} {@attach menuBarStyles}>
  <div>
    <FileMenu {lang} {onOpen} {onSave} {onSaveAs} extraItems={fileItems} />
    <input
      class="music-reference-add"
      type="file"
      accept={REFERENCE_ACCEPT}
      hidden
      bind:this={referenceInput}
      onchange={addReference}
    />
    {#if stemsAt && stemsDialog.need()}
      <stemsDialog.component
        {t}
        {lang}
        {audioFormats}
        at={stemsAt}
        onExport={(...choice) => void onExport(...choice)}
        onClose={() => (stemsAt = null)}
      />
    {/if}
  </div>
  <QuickAccess
    {lang}
    canSave={unsaved}
    canUndo={controller.canUndo}
    canRedo={controller.canRedo}
    {onSave}
    onUndo={() => controller.undo()}
    onRedo={() => controller.redo()}
    search={() =>
      import('./command-search').then((m) =>
        m.source({
          row: () => row,
          t: (key, params) => t(key, params),
          lang: () => lang,
          fileItems: () => fileItems,
          barMenu,
        }),
      )}
  />
  {#if musicLibrary}
    <span class="music-toolbar-item" role="group" aria-label={t('libraryShort')}>
      <LibraryButton
        label={t('libraryShort')}
        tooltip={t('libraryTooltip')}
        href={musicLibrary.href}
        onclick={openMusicLibrary}
        data="music-library"
        command="music.libraryTooltip"
      >
        {#snippet icon()}<g>{@html trustedHtml(LIBRARY_ICON)}</g>{/snippet}
      </LibraryButton>
    </span>
  {/if}
  <div class="music-group" role="group" aria-label={t('scoreView')}>
    <span class="gladoffice-tool-separator" aria-hidden="true"></span>
    <button
      type="button"
      class="music-tool music-accompaniment"
      data-command="music.showAccompaniment"
      aria-pressed={accompaniment}
      aria-label={t('showAccompaniment')}
      title={t('showAccompanimentTooltip')}
      onclick={() => {
        hint = null
        onAccompaniment(!accompaniment)
      }}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true"
        ><path d="M2 4h12M2 7h12M2 10h12" /><path d="M2 13h12" class="faint" /></svg
      >
      <span class="music-tool-label">{t('showAccompaniment')}</span>
    </button>
    <button
      type="button"
      class="music-tool"
      data-command="music.pianoRoll"
      aria-pressed={controller.pianoRoll}
      disabled={!editable || listening}
      aria-label={t('pianoRoll')}
      title={t('pianoRollTooltip')}
      onclick={() => {
        hint = null
        controller.pianoRoll = !controller.pianoRoll
      }}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M2 2v12h12M2 5h2M2 8h2M2 11h2" />
        <path d="M5 10h3v2H5zM8 6h3v2H8zM11 2h3v2h-3z" />
      </svg>
      <span class="music-tool-label">{t('pianoRoll')}</span>
    </button>
  </div>
  {#if listening}
    <span class="music-toolbar-item" role="group" aria-label={t('scoreView')}>
      <button
        type="button"
        class="music-tool music-edit-score"
        data-command="music.editScore"
        aria-label={t('editScore')}
        title={t('editScore')}
        onclick={() => (listening = false)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><path d="M10.5 2.5l3 3-8 8H2.5v-3z" /><path d="M9 4l3 3" /></svg
        >
        <span class="music-tool-label">{t('editScore')}</span>
      </button>
    </span>
  {/if}
  <div class="music-group music-transport" role="group" aria-label={t('transport')}>
    <span class="gladoffice-tool-separator" aria-hidden="true"></span>
    <!-- Play/Pause, Stop and Loop are icons only, square at every width (owner, 2026-11-20):
         the state is in the tooltip and the name -->
    <button
      type="button"
      class="music-tool gladoffice-tool-button music-play"
      data-command="music.play"
      class:busy={player.waiting}
      aria-pressed={player.playing}
      aria-busy={player.waiting}
      aria-label={player.waiting ? t('preparingSound') : player.playing ? t('pause') : t('play')}
      title={player.waiting
        ? t('preparingSound')
        : `${player.playing ? t('pause') : t('play')} (${t('spaceKey')})`}
      onclick={togglePlay}
    >
      {#if player.waiting}
        <svg class="music-spinner" viewBox="0 0 16 16" aria-hidden="true"
          ><path d="M8 2.5a5.5 5.5 0 1 1-5.5 5.5" /></svg
        >
      {:else if player.playing}
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><rect x="4" y="3" width="3" height="10" /><rect x="9" y="3" width="3" height="10" /></svg
        >
      {:else}
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.5v9l7-4.5z" /></svg>
      {/if}
    </button>
    <button
      type="button"
      class="music-tool gladoffice-tool-button"
      aria-label={t('stop')}
      data-command="music.stop"
      title={t('stop')}
      onclick={() => player.stop()}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true"
        ><rect class="filled" x="4" y="4" width="8" height="8" /></svg
      >
    </button>
    {#if controller.midiKeyboard}
      <button
        type="button"
        class="music-tool gladoffice-tool-button"
        aria-pressed={controller.recording}
        aria-label={t('recordTake')}
        data-command="music.recordTake"
        title={t('recordTakeTooltip')}
        disabled={!editable || controller.readOnly || controller.lockedElsewhere}
        onclick={() => (controller.recording = !controller.recording)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><circle class="filled" cx="8" cy="8" r="4.5" /></svg
        >
      </button>
      <LazySelect
        aria-label={t('recordGrid')}
        data-command="music.recordGrid"
        title={t('recordGrid')}
        value={String(recordGrid)}
        options={['8', '16', '32'].map((value) => ({ value, label: `1/${value}` }))}
        onchange={(event) => {
          recordGrid = Number(event.currentTarget.value) as RecordGrid
          writeRecordGrid(recordGrid)
        }}
      />
    {/if}
    <button
      type="button"
      class="music-tool gladoffice-tool-button"
      aria-pressed={looping}
      aria-label={t('loop')}
      data-command="music.loop"
      title={t('loopTooltip')}
      disabled={controller.recording}
      onclick={toggleLoop}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true"
        ><path
          d="M3 9V7a3 3 0 0 1 3-3h7m0 0-2-2m2 2-2 2M13 7v2a3 3 0 0 1-3 3H3m0 0 2 2m-2-2 2-2"
        /></svg
      >
    </button>
    <input
      class="music-scrubber"
      type="range"
      min="0"
      max={Math.max(0, player.duration)}
      step="any"
      value={Math.min(now, player.duration)}
      aria-label={t('seekPosition')}
      data-command="music.seekPosition"
      aria-valuetext={t('positionOf', { at: clock(now), total: clock(player.duration) })}
      disabled={!player.duration || controller.recording}
      oninput={(event) => seek(Number((event.currentTarget as HTMLInputElement).value))}
      onkeydown={scrubKey}
    />
    <!-- a time reads "position / length" left to right in every language -->
    <span class="music-clock" dir="ltr" aria-label={t('position')}
      >{clock(now)} / {clock(player.duration)}</span
    >
    <button
      type="button"
      class="music-tool music-metronome"
      data-command="music.metronome"
      aria-pressed={metronome.on}
      aria-label={t('metronome')}
      title={t('metronomeTooltip')}
      onclick={() => setMetronome({ ...metronome, on: !metronome.on })}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 2h4l2.5 12h-9zM8 10.5 12 4" /></svg>
      <span class="music-tool-label">{t('metronome')}</span>
    </button>
    <LazySelect
      class="music-count-in"
      aria-label={t('countIn')}
      data-command="music.countIn"
      title={t('countIn')}
      value={String(metronome.countIn)}
      options={[
        { value: '0', label: t('countInOff') },
        { value: '1', label: t('countInOne') },
        { value: '2', label: t('countInTwo') },
      ]}
      onchange={(event) =>
        setMetronome({ ...metronome, countIn: Number(event.currentTarget.value) as 0 | 1 | 2 })}
    />
    <LazySelect
      aria-label={t('practiceSpeed')}
      data-command="music.practiceSpeed"
      title={t('practiceSpeedTooltip')}
      disabled={controller.recording}
      value={String(player.speed)}
      options={[0.5, 0.6, 0.7, 0.8, 0.9, 1].map((speed) => ({
        value: String(speed),
        label: new Intl.NumberFormat(lang, { style: 'percent' }).format(speed),
      }))}
      onchange={(event) => player.setSpeed(Number(event.currentTarget.value))}
    />
    {#if canHum}
      <button
        type="button"
        class="music-tool music-record-melody"
        data-command="music.recordMelody"
        aria-expanded={!!humAt}
        aria-label={t('recordMelody')}
        title={t('recordMelodyTooltip')}
        disabled={!editable || controller.readOnly || controller.lockedElsewhere}
        onclick={(event) => {
          // where the take goes is taken now: a selection made or a track deleted while the
          // dialog loads never sends it elsewhere
          humAt = humAt ? null : humPress(event)
        }}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><path
            d="M8 1.5a2 2 0 0 0-2 2V8a2 2 0 0 0 4 0V3.5a2 2 0 0 0-2-2zM4 7.5a4 4 0 0 0 8 0M8 11.5v3"
          /></svg
        >
        <span class="music-tool-label">{t('recordMelody')}</span>
      </button>
    {/if}
    {#if canDecode}
      <button
        type="button"
        class="music-tool music-melody-from-file"
        data-command="music.melodyFromFile"
        aria-label={t('melodyFromFile')}
        title={t('melodyFromFileTooltip')}
        disabled={!editable || controller.readOnly || controller.lockedElsewhere}
        onclick={(event) => {
          humAt = null
          picking = humPress(event)
          audioPicker?.click()
        }}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><path
            d="M9.5 1.5h-6v13h9V4.5zM9.5 1.5v3h3M7 12V7l3-.8M7 12a1.2 1.2 0 1 1-2.4 0 1.2 1.2 0 0 1 2.4 0"
          /></svg
        >
        <span class="music-tool-label">{t('melodyFromFile')}</span>
      </button>
      <input
        bind:this={audioPicker}
        type="file"
        accept="audio/*"
        hidden
        onchange={(event) => {
          const input = event.currentTarget
          const file = input.files?.[0]
          input.value = ''
          if (file && picking) humAt = { ...picking, file }
          picking = null
        }}
      />
    {/if}
    {#if humAt && humRecord.need()}
      <humRecord.component
        {controller}
        {t}
        {lang}
        countIn={metronome.countIn}
        at={humAt}
        target={humAt.target}
        file={humAt.file}
        front={player.front}
        onClose={() => (humAt = null)}
      />
    {/if}
    <label class="music-tempo" title={t('tempo')}>
      <span>{t('bpm')}</span>
      <input
        type="number"
        min={BPM_RANGE.min}
        max={BPM_RANGE.max}
        aria-label={t('tempo')}
        data-command="music.tempo"
        value={controller.doc.global.bpm}
        onchange={(event) => setTempo(event.currentTarget as HTMLInputElement)}
      />
    </label>
  </div>
  <div class="music-group" role="group" aria-label={t('marks')}>
    <span class="gladoffice-tool-separator" aria-hidden="true"></span>
    <button
      type="button"
      class="music-tool"
      aria-pressed={panelTab === 'marks'}
      aria-label={t('marks')}
      title={t('marksTooltip')}
      data-command="music.marks"
      onclick={() => {
        panelTab = panelTab === 'marks' ? 'tracks' : 'marks'
        panelSheet = panelTab === 'marks'
      }}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true"
        ><path d="M3 2.5l10 3.5-10 3.5" /><circle cx="8" cy="13.5" r="1.4" class="filled" /></svg
      >
      <span class="music-tool-label">{t('marks')}</span>
    </button>
  </div>
  <div class="music-group" role="group" aria-label={t('bars')}>
    <span class="gladoffice-tool-separator" aria-hidden="true"></span>
    <button
      type="button"
      class="music-tool"
      title={`${t('addEditChord')} (K)`}
      disabled={!currentBar}
      aria-label={t('addEditChord')}
      data-command="music.addEditChord"
      onclick={openSelectedChord}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true"
        ><ellipse cx="6.5" cy="12" rx="2.2" ry="1.6" /><ellipse
          cx="6.5"
          cy="8.5"
          rx="2.2"
          ry="1.6"
        /><ellipse cx="6.5" cy="5" rx="2.2" ry="1.6" /><path d="M8.7 12V1.5" /></svg
      >
      <span class="music-tool-label">{t('addEditChord')}</span>
    </button>
    <button
      type="button"
      class="music-tool"
      title={t('addBarAfter')}
      disabled={!currentBar}
      aria-label={t('addBar')}
      data-command="music.addBar"
      onclick={() => editBar('addBar')}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true"
        ><path d="M2 3.5v9M8 3.5v9M2 6h6M2 10h6M12 6v4M10 8h4" /></svg
      >
      <span class="music-tool-label">{t('addBar')}</span>
    </button>
    <button
      type="button"
      class="music-tool"
      title={t('duplicateBar')}
      disabled={!currentBar}
      aria-label={t('duplicate')}
      data-command="music.duplicateBar"
      onclick={() => editBar('duplicateBar')}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true"
        ><rect x="5.5" y="5.5" width="8" height="8" rx="1" /><path
          d="M3.5 10.5h-.5a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h6.5a1 1 0 0 1 1 1v.5"
        /></svg
      >
      <span class="music-tool-label">{t('duplicate')}</span>
    </button>
    <button
      type="button"
      class="music-tool"
      title={t('deleteBar')}
      disabled={!currentBar}
      aria-label={t('delete')}
      data-command="music.deleteBar"
      onclick={() => editBar('deleteBar')}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true"
        ><path
          d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9a1 1 0 0 0 1 .9h4.6a1 1 0 0 0 1-.9L12 4M6.8 6.5v5M9.2 6.5v5"
        /></svg
      >
      <span class="music-tool-label">{t('delete')}</span>
    </button>
    {#if canSuggest}
      <button
        type="button"
        class="music-tool music-suggest"
        aria-pressed={!!suggestion}
        aria-label={t('suggestChords')}
        data-command="music.suggestChords"
        title={t('suggestChordsTooltip')}
        onclick={() => (suggestion ? (suggestion = null) : suggest())}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><path
            d="M3 13V6m0 0h3.5M10 13V3m0 0h3M8 1.5l.6 1.4 1.4.6-1.4.6L8 5.5l-.6-1.4L6 3.5l1.4-.6z"
          /></svg
        >
        <span class="music-tool-label">{t('suggestChords')}</span>
      </button>
    {/if}
    <button
      type="button"
      class="music-tool music-transpose-button"
      aria-expanded={!!transposeAt}
      aria-label={t('transpose')}
      data-command="music.transpose"
      title={t('transposeTooltip')}
      disabled={!editable}
      onclick={(event) => {
        const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
        transposeAt = transposeAt ? null : { x: box.left, y: box.bottom }
      }}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true"
        ><path d="M4 13V3m0 0L1.5 5.5M4 3l2.5 2.5M12 3v10m0 0-2.5-2.5M12 13l2.5-2.5" /></svg
      >
      <span class="music-tool-label">{t('transpose')}</span>
    </button>
  </div>
  <span
    class="music-render-state"
    aria-live="polite"
    data-render-ms={player.lastRender?.ms}
    data-render-full={player.lastRender?.full}
    >{player.rendering ? t('rendering') : player.lastRender ? t('ready') : ''}</span
  >
</div>

<style>
  /* The top row takes the SVG family's look (docs/spec/music/editor.md, Top row): no border
     at rest, the kind colour on its 14 % fill when pressed, groups parted by the shared
     divider; the labelled buttons keep their labels. A pressed button's label is text, so it
     takes the kind's hover shade, which reaches 4.5:1 on that fill in both themes. */
  .music-toolbar > .music-group {
    gap: var(--space-1);
    padding-inline-start: 0;
    border-inline-start: 0;
  }
  .music-toolbar .music-tool[aria-pressed='true'] {
    border-color: transparent;
    background: color-mix(in srgb, var(--accent) 14%, transparent);
    color: var(--accent-dark);
  }
  /* never taller than the row's controls: its Arabic label in Firefox on Linux grew the tempo
     field to 30 px and moved File's line down (docs/spec/shell.md, The File row) */
  .music-tempo {
    max-block-size: var(--control-height);
  }
</style>
