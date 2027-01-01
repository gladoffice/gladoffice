<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { Check } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import {
    resizePresets,
    sizeParam,
    startOrientation,
    turned,
    type Orientation,
    type SizePreset,
  } from '../../data/presets'
  import { resolveKind } from '../../export/html/kind'
  import { resizedCopy } from '../../utils/resize'
  import { parseBoxLength } from '../../utils/fontSteps'
  import { getEditorConfig } from '../config'
  import { toast } from '../overlays.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Modal from '../ui/Modal.svelte'
  import NumberField from '../ui/NumberField.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import { ui } from '../uiState.svelte'
  import FoldRow from './FoldRow.svelte'
  import { onSide } from '../../fold/fold'
  import type { PageFold } from '../../types-fold'
  import { isVideo } from '../../video/model'

  /**
   * Resize the open design in place, each page scaled as one drawing or, when asked, laid out
   * again, or create re-laid-out copies for several formats at once. Nothing gets stretched.
   */
  const { onCreateDocument } = getEditorConfig()
  /** the sizes this kind of document offers: slide sizes in a deck (editors.md, Resize by kind) */
  const presets = $derived(resizePresets(resolveKind(editor.doc)))

  let mode = $state<'this' | 'copies'>('this')
  let w = $state(0)
  let h = $state(0)
  let scaleContent = $state(true)
  let relayout = $state(false)
  let fold = $state.raw<PageFold | null>(null)
  /** an untouched Fold row leaves the pages' own folds */
  let refold = $state(false)
  let presetId = $state<string | null>(null)
  /** every size shows in this orientation (presentation.md, Size presets) */
  let orientation = $state<Orientation>('portrait')
  let picked = $state.raw(new Set<string>())
  let busy = $state(false)

  /** Design's dialog is large, the gallery frame's size; Slides and Video keep the small one
   * (presentation.md, Dialog size in a design) */
  const large = $derived(resolveKind(editor.doc) === 'design')
  /** a typed `1in` is the page's inch: a deck's is 144 px */
  const parse = (text: string) => parseBoxLength(text, resolveKind(editor.doc) === 'deck')
  const open = $derived(ui.dialog === 'resize')
  const close = () => (ui.dialog = null)

  // re-sync with the document each time the dialog opens
  $effect.pre(() => {
    if (!open) return
    untrack(() => {
      w = editor.doc.width
      h = editor.doc.height
      presetId = null
      orientation = startOrientation(w, h)
      scaleContent = true
      relayout = false
      const folded = editor.doc.pages.find((p) => p.fold)?.fold
      fold = folded ? onSide(folded, false) : null
      refold = false
      picked = new Set()
    })
  })

  /** a preset's name in the chosen orientation ("16:9 presentation", "A4") */
  const label = (p: SizePreset) => t(p.name, { size: sizeParam(p, orientation) })

  const turn = (o: Orientation) => {
    orientation = o
    const chosen = presets.find((p) => p.id === presetId)
    if (!chosen) return
    const size = turned(chosen, o)
    w = size.width
    h = size.height
  }

  const applyThis = () => {
    const before = editor.doc
    // the canvas fits a new size
    const scale = scaleContent && !relayout ? 'whole' : scaleContent
    editor.resizeDoc(Math.round(w), Math.round(h), scale, refold ? fold : undefined)
    if (editor.doc !== before) toast(t('Resized'))
    close()
  }

  const createCopies = async () => {
    if (!onCreateDocument || !picked.size || busy) return
    busy = true
    try {
      const source = editor.doc
      const targets = presets.filter((p) => picked.has(p.id))
      for (const p of targets) {
        const { width, height } = turned(p, orientation)
        await onCreateDocument(resizedCopy(source, width, height, `${source.name} — ${label(p)}`))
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

  const toggle = (id: string) => {
    const next = new Set(picked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    picked = next
  }
</script>

<Modal
  {open}
  onClose={close}
  title={isVideo(editor.doc) ? t('Resize video') : t('Resize design')}
  {large}
  footer={large ? controls : undefined}
>
  {#if onCreateDocument}
    <div class="field">
      <Segmented
        options={[
          {
            value: 'this',
            label: t('Resize this design'),
            command: 'dialog.resize.Resize this design',
          },
          {
            value: 'copies',
            label: t('Create resized copies'),
            command: 'dialog.resize.Create resized copies',
          },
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

  <div class="field">
    <Segmented
      options={[
        { value: 'portrait', label: t('Portrait') },
        { value: 'landscape', label: t('Landscape') },
      ]}
      value={orientation}
      onChange={turn}
    />
  </div>

  <div class="artboard-scroll presets" class:large>
    {#each presets as p (p.id)}
      {@const selected = mode === 'this' ? presetId === p.id : picked.has(p.id)}
      {@const size = turned(p, orientation)}
      {@const k = 18 / Math.max(size.width, size.height)}
      <button
        type="button"
        title="{label(p)} — {size.width} × {size.height} px{p.hint ? ` — ${t(p.hint)}` : ''}"
        data-preset={p.id}
        onclick={() => {
          if (mode === 'copies') return toggle(p.id)
          w = size.width
          h = size.height
          presetId = p.id
        }}
        class="preset"
        class:selected
        aria-pressed={selected}
      >
        <!-- tiny proportional rectangle so formats are recognisable at a glance -->
        <span class="swatch-box">
          <span
            class="swatch"
            style:width="{Math.max(4, size.width * k)}px"
            style:height="{Math.max(3, size.height * k)}px"
          ></span>
        </span>
        <span class="preset-text">
          <span class="preset-name">{label(p)}</span>
          <span class="preset-size">{size.width} × {size.height} px</span>
          {#if p.hint}<span class="preset-hint">{t(p.hint)}</span>{/if}
        </span>
        {#if mode === 'copies' && selected}
          <Icon icon={Check} size={14} class="picked" />
        {/if}
      </button>
    {/each}
  </div>

  {#if !large}{@render controls()}{/if}
</Modal>

{#snippet box(on: boolean)}
  <span aria-hidden="true" class="artboard-checkbox" class:on>
    <Icon icon={Check} size={12} strokeWidth={3} />
  </span>
{/snippet}

{#snippet controls()}
  {#if mode === 'this'}
    <div class="size-row">
      <NumberField
        label={t('W')}
        command="dialog.resize.W"
        value={w}
        min={50}
        max={8000}
        unit="px"
        {parse}
        onCommit={(v) => {
          w = v
          presetId = null
        }}
      />
      <NumberField
        label={t('H')}
        command="dialog.resize.H"
        value={h}
        min={50}
        max={8000}
        unit="px"
        {parse}
        onCommit={(v) => {
          h = v
          presetId = null
        }}
      />
    </div>

    {#if large}
      <FoldRow
        {fold}
        onChange={(next) => {
          fold = next
          refold = true
        }}
      />
    {/if}

    <label class="scale-option">
      <input
        type="checkbox"
        class="sr-only"
        bind:checked={scaleContent}
        data-command="dialog.resize.Scale the content to fit"
      />
      {@render box(scaleContent)}
      <span class="scale-label">{t('Scale the content to fit')}</span>
    </label>
    <!-- a deck's slides always scale as one piece -->
    {#if scaleContent && resolveKind(editor.doc) !== 'deck'}
      <label class="scale-option">
        <input
          type="checkbox"
          class="sr-only"
          bind:checked={relayout}
          data-command="dialog.resize.Re-lay-out elements to fit"
        />
        {@render box(relayout)}
        <span class="scale-label">{t('Re-lay-out elements to fit (no stretching)')}</span>
      </label>
    {/if}

    <div class="gladoffice-dialog-actions">
      <button
        type="button"
        onclick={applyThis}
        class="gladoffice-dialog-primary"
        data-command="dialog.resize.Resize">{t('Resize')}</button
      >
    </div>
  {:else}
    <div class="gladoffice-dialog-actions">
      <button
        type="button"
        disabled={!picked.size || busy}
        aria-busy={busy}
        onclick={() => void createCopies()}
        class="gladoffice-dialog-primary"
      >
        {picked.size
          ? t('Create copies ({count})', { count: picked.size })
          : t('Pick at least one format')}
      </button>
    </div>
  {/if}
{/snippet}

<style>
  /* the check box is hidden under its drawn box, which shows the focus ring for it */
  .sr-only:focus-visible + .artboard-checkbox {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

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

  /* the gallery dialog's size (packages/ui/src/gallery-dialog.css; Modal-frame.test.ts),
     here in the lazy chunk so Modal's first-open CSS stays as it was */
  :global(.artboard-modal.modal-large) {
    width: min(1600px, calc(100vw - 32px));
    height: min(1000px, calc(100vh - 48px));
  }

  /* the large dialog: as many columns as fit, one at phone width; its body scrolls */
  .presets.large {
    max-height: none;
    grid-template-columns: repeat(auto-fill, minmax(min(13rem, 100%), 1fr));
    overflow: visible;
    padding-right: 0;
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
    text-align: start;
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

  .preset-hint {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    color: var(--color-ink-500);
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

  .scale-label {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-700);
  }
</style>
