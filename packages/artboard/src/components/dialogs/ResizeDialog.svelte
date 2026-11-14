<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { Check } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { resizePresets } from '../../data/presets'
  import { resolveKind } from '../../export/html/kind'
  import { resizedCopy } from '../../utils/resize'
  import { getEditorConfig } from '../config'
  import { toast } from '../overlays.svelte'
  import Icon from '../ui/Icon.svelte'
  import Modal from '../ui/Modal.svelte'
  import NumberField from '../ui/NumberField.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import { ui } from '../uiState.svelte'
  import { isVideo } from '../../video/model'

  /**
   * Resize the open design in place, or — the deterministic "magic resize" —
   * create re-laid-out copies for several formats at once. Content is scaled
   * uniformly and re-anchored to page edges; nothing gets stretched.
   */
  const { onCreateDocument } = getEditorConfig()
  /** the sizes this kind of document offers: slide sizes in a deck (editors.md, Resize by kind) */
  const presets = $derived(resizePresets(resolveKind(editor.doc)))

  let mode = $state<'this' | 'copies'>('this')
  let w = $state(0)
  let h = $state(0)
  let scaleContent = $state(true)
  let presetName = $state<string | null>(null)
  let picked = $state.raw(new Set<string>())
  let busy = $state(false)

  const open = $derived(ui.dialog === 'resize')
  const close = () => (ui.dialog = null)

  // re-sync with the document each time the dialog opens
  $effect.pre(() => {
    if (!open) return
    untrack(() => {
      w = editor.doc.width
      h = editor.doc.height
      presetName = null
      scaleContent = true
      picked = new Set()
    })
  })

  const applyThis = () => {
    editor.resizeDoc(Math.round(w), Math.round(h), scaleContent)
    editor.fit()
    toast(t('Resized'))
    close()
  }

  const createCopies = async () => {
    if (!onCreateDocument || !picked.size || busy) return
    busy = true
    try {
      const source = editor.doc
      const targets = presets.filter((p) => picked.has(p.name))
      for (const p of targets) {
        await onCreateDocument(
          resizedCopy(source, p.width, p.height, `${source.name} — ${t(p.name)}`),
        )
      }
      toast(
        targets.length === 1
          ? t('1 resized copy created')
          : t('{count} resized copies created', { count: targets.length }),
      )
      close()
    } finally {
      busy = false
    }
  }

  const toggle = (name: string) => {
    const next = new Set(picked)
    if (next.has(name)) next.delete(name)
    else next.add(name)
    picked = next
  }
</script>

<Modal {open} onClose={close} title={isVideo(editor.doc) ? t('Resize video') : t('Resize design')}>
  {#if onCreateDocument}
    <div class="field">
      <Segmented
        options={[
          { value: 'this', label: t('Resize this design') },
          { value: 'copies', label: t('Create resized copies') },
        ]}
        value={mode}
        onChange={(m) => (mode = m)}
      />
    </div>
  {/if}

  {#if mode === 'copies'}
    <p class="hint">
      {t(
        'Pick one or more formats. Each gets its own copy, re-laid-out to fit — this design stays as it is.',
      )}
    </p>
  {/if}

  <div class="artboard-scroll presets">
    {#each presets as p (p.name)}
      {@const selected = mode === 'this' ? presetName === p.name : picked.has(p.name)}
      {@const k = 18 / Math.max(p.width, p.height)}
      <button
        type="button"
        title="{t(p.name)} — {p.width} × {p.height}px"
        onclick={() => {
          if (mode === 'copies') return toggle(p.name)
          w = p.width
          h = p.height
          presetName = p.name
        }}
        class="preset"
        class:selected
      >
        <!-- tiny proportional rectangle so formats are recognisable at a glance -->
        <span class="swatch-box">
          <span
            class="swatch"
            style:width="{Math.max(4, p.width * k)}px"
            style:height="{Math.max(3, p.height * k)}px"
          ></span>
        </span>
        <span class="preset-text">
          <span class="preset-name">{t(p.name)}</span>
          <span class="preset-size">{p.width} × {p.height}px</span>
        </span>
        {#if mode === 'copies' && selected}
          <Icon icon={Check} size={14} class="picked" />
        {/if}
      </button>
    {/each}
  </div>

  {#if mode === 'this'}
    <div class="size-row">
      <NumberField
        label={t('W')}
        value={w}
        min={50}
        max={8000}
        suffix="px"
        onCommit={(v) => {
          w = v
          presetName = null
        }}
      />
      <NumberField
        label={t('H')}
        value={h}
        min={50}
        max={8000}
        suffix="px"
        onCommit={(v) => {
          h = v
          presetName = null
        }}
      />
    </div>

    <label class="scale-option">
      <input type="checkbox" class="sr-only" bind:checked={scaleContent} />
      <span aria-hidden="true" class="checkbox" class:on={scaleContent}>
        <Icon icon={Check} size={12} strokeWidth={3} />
      </span>
      <span class="scale-label">{t('Re-lay-out elements to fit (no stretching)')}</span>
    </label>

    <button type="button" onclick={applyThis} class="primary">{t('Resize')}</button>
  {:else}
    <button
      type="button"
      disabled={!picked.size || busy}
      aria-busy={busy}
      onclick={() => void createCopies()}
      class="primary"
    >
      {picked.size
        ? t('Create copies ({count})', { count: picked.size })
        : t('Pick at least one format')}
    </button>
  {/if}
</Modal>

<style>
  .field {
    margin-bottom: 0.75rem;
  }

  .hint {
    margin-bottom: 0.75rem;
    font-size: 0.75rem;
    line-height: 1.625;
    color: var(--color-ink-500);
  }

  .presets {
    display: grid;
    max-height: 14rem;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
    overflow-y: auto;
    padding-right: 0.25rem;
  }

  .preset {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    text-align: left;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    border-color: var(--color-ink-100);
    transition-duration: 150ms;
  }

  .selected {
    border-color: var(--color-brand-500);
    background-color: color-mix(in oklab, var(--color-brand-50) 50%, transparent);
    box-shadow: 0 0 0 1px var(--color-brand-500);
  }

  @media (hover: hover) {
    .preset:not(.selected):hover {
      border-color: var(--color-ink-300);
    }
  }

  .preset :global(.picked) {
    flex-shrink: 0;
    color: var(--color-brand-600);
  }

  .swatch-box {
    display: flex;
    height: 1.25rem;
    width: 1.25rem;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
  }

  .swatch {
    border-radius: 2px;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-300);
    background-color: var(--color-ink-50);
  }

  .preset-text {
    min-width: 0;
    flex: 1;
  }

  .preset-name {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-900);
  }

  .preset-size {
    display: block;
    font-size: 11px;
    color: var(--color-ink-400);
  }

  .size-row {
    margin-top: 1rem;
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .scale-option {
    margin-top: 0.75rem;
    display: flex;
    cursor: pointer;
    align-items: center;
    gap: 0.5rem;
    -webkit-user-select: none;
    user-select: none;
  }

  /* visually hidden; the class name also keeps it out of the E2E reachability checks */
  .sr-only {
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

  .checkbox {
    display: flex;
    height: 18px;
    width: 18px;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-300);
    background-color: var(--color-surface);
    color: transparent;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .checkbox.on {
    border-color: var(--color-brand-600);
    background-color: var(--color-brand-600);
    color: var(--color-on-brand);
  }

  .scale-label {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-700);
  }

  .primary {
    margin-top: 1rem;
    width: 100%;
    border-radius: 0.75rem;
    background-color: var(--color-brand-600);
    padding-block: 0.625rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    font-weight: 600;
    color: var(--color-on-brand);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .primary:hover {
      background-color: var(--color-brand-700);
    }
  }
</style>
