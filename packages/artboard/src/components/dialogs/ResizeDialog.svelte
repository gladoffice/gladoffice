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

  const PRIMARY =
    'mt-4 w-full rounded-xl bg-brand-600 py-2.5 text-sm font-semibold text-on-brand transition-colors hover:bg-brand-700'
</script>

<Modal {open} onClose={close} title={isVideo(editor.doc) ? t('Resize video') : t('Resize design')}>
  {#if onCreateDocument}
    <div class="mb-3">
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
    <p class="mb-3 text-xs leading-relaxed text-ink-500">
      {t(
        'Pick one or more formats. Each gets its own copy, re-laid-out to fit — this design stays as it is.',
      )}
    </p>
  {/if}

  <div class="artboard-scroll grid max-h-56 grid-cols-2 gap-2 overflow-y-auto pr-1">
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
        class="flex items-center gap-2 rounded-lg border px-3 py-2 text-left transition-colors {selected
          ? 'border-brand-500 bg-brand-50/50 ring-1 ring-brand-500'
          : 'border-ink-100 hover:border-ink-300'}"
      >
        <!-- tiny proportional rectangle so formats are recognisable at a glance -->
        <span class="flex h-5 w-5 shrink-0 items-center justify-center">
          <span
            class="rounded-[2px] border border-ink-300 bg-ink-50"
            style:width="{Math.max(4, p.width * k)}px"
            style:height="{Math.max(3, p.height * k)}px"
          ></span>
        </span>
        <span class="min-w-0 flex-1">
          <span class="block truncate text-xs font-medium text-ink-900">{t(p.name)}</span>
          <span class="block text-[11px] text-ink-400">{p.width} × {p.height}px</span>
        </span>
        {#if mode === 'copies' && selected}
          <Icon icon={Check} size={14} class="shrink-0 text-brand-600" />
        {/if}
      </button>
    {/each}
  </div>

  {#if mode === 'this'}
    <div class="mt-4 flex items-center gap-2">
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

    <label class="mt-3 flex cursor-pointer select-none items-center gap-2">
      <input type="checkbox" class="sr-only" bind:checked={scaleContent} />
      <span
        aria-hidden="true"
        class="flex h-[18px] w-[18px] items-center justify-center rounded-md border transition-colors {scaleContent
          ? 'border-brand-600 bg-brand-600 text-on-brand'
          : 'border-ink-300 bg-surface text-transparent'}"
      >
        <Icon icon={Check} size={12} strokeWidth={3} />
      </span>
      <span class="text-xs text-ink-700">{t('Re-lay-out elements to fit (no stretching)')}</span>
    </label>

    <button type="button" onclick={applyThis} class={PRIMARY}>{t('Resize')}</button>
  {:else}
    <button
      type="button"
      disabled={!picked.size || busy}
      aria-busy={busy}
      onclick={() => void createCopies()}
      class={PRIMARY}
    >
      {picked.size
        ? t('Create copies ({count})', { count: picked.size })
        : t('Pick at least one format')}
    </button>
  {/if}
</Modal>
