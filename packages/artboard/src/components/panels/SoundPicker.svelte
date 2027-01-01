<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onDestroy, untrack } from 'svelte'
  import { Play } from 'lucide'
  import { isSfxId, type SfxId } from '@gladoffice/music-core/sfx-ids'
  import { blobToDataUrl } from '@gladoffice/platform/base64'
  import { pickFile } from '../../export/images'
  import { t } from '../../i18n'
  import { GLADSOUND_ACCEPT, renderedSound } from '../../media/gladsound'
  import { dropSoundTarget, setSoundTarget } from '../../sound/library-target'
  import { soundMenu } from '../../sound/menu.svelte'
  import { previewSound } from '../../sound/player'
  import type { EffectSound } from '../../types'
  import { getEditorConfig } from '../config'
  import { toast } from '../overlays.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'

  /**
   * The Sound row of the Animate panel (docs/spec/sound-effects.md, UI): None, the common
   * built-in sounds and the document's own by their name in the UI language, and an imported
   * sound when the value is one; ▶ plays the chosen sound once. Picking never plays anything.
   * The last rows take a `.gladsound` file, kept as its WAV, and any sound of the library.
   * With `only`, it lists those sounds and the chosen one, and neither last row.
   */
  let {
    value,
    onChange,
    command,
    only,
  }: {
    only?: readonly SfxId[]
    value: EffectSound | undefined
    onChange: (sound: EffectSound | undefined) => void
    /** the start of its controls' coverage ids, as `data-command` (`<command>.Sound`) */
    command?: string
  } = $props()

  /** the option an imported sound shows as */
  const IMPORTED = 'imported'
  /** the row that asks for a file */
  const FILE = 'file'
  /** the row that opens the sound library */
  const LIBRARY = 'library'
  const openLibrary = untrack(() => only) ? undefined : getEditorConfig().openLibrary
  const menu = soundMenu(() => only && (isSfxId(value) ? [...only, value] : only))
  const take = (sound: SfxId) => onChange(sound)
  onDestroy(() => dropSoundTarget(take))
  /** who made the chosen sound (docs/spec/sound-effects.md) */
  const credit = $derived.by(() => {
    const author = isSfxId(value) && menu.info(value)?.author
    return author ? t('By {author}', { author }) : ''
  })

  async function chooseFile() {
    const file = await pickFile(GLADSOUND_ACCEPT)
    if (!file) return
    try {
      const wav = await renderedSound(file)
      onChange({ name: file.name.slice(-200), src: await blobToDataUrl(wav) })
    } catch {
      toast(t('Could not import {name}', { name: file.name }))
    }
  }

  const selected = $derived(value === undefined ? '' : typeof value === 'string' ? value : IMPORTED)
</script>

<div class="sound-picker" data-sound-picker>
  <div class="sound-row">
    <div class="sound-field">
      <span class="sound-label" aria-hidden="true">{t('Sound')}</span>
      <Select
        data-sound=""
        data-command={command && `${command}.Sound`}
        aria-label={t('Sound')}
        title={credit || undefined}
        class="sound"
        value={selected}
        options={[
          { value: '', label: t('None') },
          ...(value !== undefined && typeof value !== 'string'
            ? [{ value: IMPORTED, label: t('{name} (from the file)', { name: value.name }) }]
            : []),
          ...menu.sounds.map((o) => ({ value: o.id as string, label: o.label })),
          ...(only ? [] : [{ value: FILE, label: t('From a .gladsound file…') }]),
          ...(openLibrary ? [{ value: LIBRARY, label: t('Sound library') }] : []),
        ]}
        action
        onchange={(e) => {
          const v = e.currentTarget.value
          if (v === selected) return
          if (v === FILE) return void chooseFile()
          if (v === LIBRARY) {
            setSoundTarget(take)
            return openLibrary?.('sounds', { insert: true, into: 'effect' })
          }
          onChange(isSfxId(v) ? v : undefined)
        }}
      />
    </div>
    <button
      type="button"
      data-sound-preview
      data-command={command && `${command}.Play sound`}
      aria-label={t('Play sound')}
      title={t('Play sound')}
      disabled={value === undefined}
      onclick={() => value !== undefined && previewSound(value)}
      class="sound-preview"
    >
      <Icon icon={Play} size={12} />
    </button>
  </div>
  {#if credit}
    <p class="sound-credit" data-sound-credit title={credit}>{credit}</p>
  {/if}
</div>

<style>
  .sound-picker > :not(:last-child) {
    margin-block-end: 0.25rem;
  }

  .sound-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .sound-field {
    display: flex;
    min-width: 0;
    flex: 1;
    align-items: center;
    gap: 0.5rem;
  }

  .sound-label {
    flex-shrink: 0;
    color: var(--color-ink-600);
  }

  /* the shared Select (its own closed-select look) fills the row */
  .sound-field :global(.gladoffice-select) {
    flex: 1;
  }

  .sound-field :global(.sound) {
    color: var(--color-ink-700);
  }

  .sound-preview {
    display: flex;
    height: 1.75rem;
    width: 1.75rem;
    flex-shrink: 0;
    cursor: pointer;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    background-color: var(--color-ink-100);
    color: var(--color-ink-700);
  }

  @media (hover: hover) {
    .sound-preview:hover {
      background-color: var(--color-ink-200);
    }
  }

  .sound-credit {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    color: var(--color-ink-400);
  }
</style>
