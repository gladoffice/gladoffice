<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount } from 'svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import type { AudioFormat } from './audio-formats'
  import { lateText } from './late/strings.svelte'
  import { fitOverlay, showPopover } from './overlay'
  import type { MusicKey } from './strings'

  /** File › Export › Stems (docs/spec/music/interchange.md, Stems): the format and which tracks. */
  let {
    t,
    lang,
    audioFormats,
    at,
    onExport,
    onClose,
  }: {
    t: (key: MusicKey) => string
    lang: string
    audioFormats: AudioFormat[]
    at: { x: number; y: number }
    onExport: (format: string, bits: 16 | 24, stems: { muted: boolean }) => void
    onClose: () => void
  } = $props()

  const id = $props.id()
  /** a format as the Export menu names it, without the menu's "…" */
  const named = (key: MusicKey) => t(key).replace(/\s*(?:…|\.{3})$/, '')
  const COMPRESSED = { mp3: 'exportMp3', ogg: 'exportOgg', m4a: 'exportM4a', flac: 'exportFlac' }
  let format = $state('wav16')
  let muted = $state(false)
  let select: { focus(options?: FocusOptions): void }
  onMount(() => select.focus())

  function submit(event: SubmitEvent) {
    event.preventDefault()
    onClose()
    if (format.startsWith('wav')) onExport('wav', format === 'wav24' ? 24 : 16, { muted })
    else onExport(format, 24, { muted })
  }
</script>

<!-- an auto popover: Escape and a press outside close it (docs/spec/quality.md, Web platform) -->
<div
  class="music-popover music-stems gladoffice-dialog"
  popover="auto"
  role="dialog"
  aria-labelledby="{id}-title"
  aria-describedby="{id}-note"
  tabindex="-1"
  use:showPopover
  use:fitOverlay={at}
  ontoggle={(event) => event.newState === 'closed' && onClose()}
>
  <form onsubmit={submit}>
    <div class="gladoffice-dialog-header">
      <h2 class="gladoffice-dialog-title" id="{id}-title">{lateText(lang, 'stemsTitle')}</h2>
      <button
        data-close
        type="button"
        class="gladoffice-dialog-close"
        aria-label={t('close')}
        onclick={onClose}
      ></button>
    </div>
    <div class="music-field wide">
      <span id="{id}-format">{lateText(lang, 'stemsFormat')}</span>
      <Select
        bind:this={select}
        bind:value={format}
        labelledby="{id}-format"
        options={[
          { value: 'wav16', label: named('exportWav16Item') },
          { value: 'wav24', label: named('exportWav24Item') },
          ...audioFormats.map((value) => ({
            value,
            label: named(COMPRESSED[value] as MusicKey),
          })),
        ]}
      />
    </div>
    <label class="music-check">
      <input type="checkbox" bind:checked={muted} />
      <span>{lateText(lang, 'stemsMuted')}</span>
    </label>
    <p class="music-stems-note" id="{id}-note">{lateText(lang, 'stemsNote')}</p>
    <div class="gladoffice-dialog-actions">
      <button type="button" onclick={onClose}>{t('cancel')}</button>
      <button type="submit" class="gladoffice-dialog-primary">{t('exportGroup')}</button>
    </div>
  </form>
</div>

<style>
  .music-stems-note {
    margin: var(--space-2) 0 0;
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
</style>
