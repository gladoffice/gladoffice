<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Eraser, Highlighter, PenLine, Trash2 } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import Icon from '../ui/Icon.svelte'
  import { ui } from '../uiState.svelte'
  import { HIGHLIGHTER_WIDTHS, PEN_COLORS, PEN_WIDTHS, READY_PENS, type Pen } from '../../utils/ink'

  /**
   * Draw (docs/spec/parity/slides-replacement.md, rows 101–103): PowerPoint's pen tray.
   * Pick a pen or highlighter and draw on the slide; its colour and thickness change here.
   * The eraser removes the strokes it touches; Esc puts the pen down.
   */
  let pens = $state<Pen[]>(READY_PENS.map((p) => ({ ...p })))
  let active = $state<number | null>(null)

  const pick = (i: number) => {
    active = active === i && ui.pen !== 'eraser' ? null : i
    ui.pen = active === null ? null : pens[active]!
    ui.drawShape = null
  }
  const change = (patch: Partial<Pen>) => {
    if (active === null) return
    pens[active] = { ...pens[active]!, ...patch }
    ui.pen = pens[active]!
  }
  // Esc (or another tool) put the pen down
  $effect(() => {
    if (ui.pen === null || ui.pen === 'eraser') active = null
  })
  // leaving the panel (another panel, or closing it) puts the pen down too
  $effect(() => () => ui.putToolsDown())
  /** Esc with the keyboard in the panel: the pen goes down here, the selection stays */
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || (!ui.pen && !ui.drawShape)) return
    e.stopPropagation()
    ui.putToolsDown()
  }

  const inkOnSlide = $derived(
    (editor.page?.elements ?? []).filter((e) => e.type === 'shape' && e.ink).map((e) => e.id),
  )
  const current = $derived(active === null ? null : pens[active]!)
</script>

<!-- Esc from the controls inside puts the pen down -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="flex flex-col gap-3 px-3 pb-4" data-draw-panel onkeydown={onKeyDown}>
  <div class="text-[11px] font-semibold uppercase tracking-wide text-ink-400">{t('Pens')}</div>
  <div class="flex flex-wrap gap-2">
    {#each pens as pen, i (i)}
      <button
        type="button"
        data-pen={i}
        aria-pressed={active === i}
        title={t(pen.kind === 'pen' ? 'Pen' : 'Highlighter')}
        aria-label={t(pen.kind === 'pen' ? 'Pen' : 'Highlighter')}
        onclick={() => pick(i)}
        class="flex h-10 w-10 items-center justify-center rounded-lg border transition-colors {active ===
        i
          ? 'border-brand-500 bg-brand-50'
          : 'border-ink-200 hover:border-brand-300'}"
      >
        <span style:color={pen.color} class="drop-shadow-sm">
          <Icon icon={pen.kind === 'pen' ? PenLine : Highlighter} size={20} />
        </span>
      </button>
    {/each}
    <button
      type="button"
      data-eraser
      aria-pressed={ui.pen === 'eraser'}
      title={t('Eraser')}
      aria-label={t('Eraser')}
      onclick={() => {
        ui.pen = ui.pen === 'eraser' ? null : 'eraser'
        ui.drawShape = null
      }}
      class="flex h-10 w-10 items-center justify-center rounded-lg border text-ink-600 transition-colors {ui.pen ===
      'eraser'
        ? 'border-brand-500 bg-brand-50'
        : 'border-ink-200 hover:border-brand-300'}"
    >
      <Icon icon={Eraser} size={20} />
    </button>
  </div>

  {#if current}
    <div class="text-[11px] font-semibold uppercase tracking-wide text-ink-400">{t('Color')}</div>
    <div class="grid grid-cols-5 gap-1.5">
      {#each PEN_COLORS as { color, name } (color)}
        <button
          type="button"
          data-pen-color={color}
          aria-label={t(name)}
          aria-pressed={current.color === color}
          onclick={() => change({ color })}
          class="h-7 rounded-md border {current.color === color
            ? 'border-brand-500 ring-2 ring-brand-200'
            : 'border-ink-200'}"
          style:background={color}
        ></button>
      {/each}
    </div>
    <div class="text-[11px] font-semibold uppercase tracking-wide text-ink-400">
      {t('Thickness')}
    </div>
    <div class="flex gap-1.5">
      {#each current.kind === 'pen' ? PEN_WIDTHS : HIGHLIGHTER_WIDTHS as width (width)}
        <button
          type="button"
          data-pen-width={width}
          aria-label={`${width}`}
          aria-pressed={current.width === width}
          onclick={() => change({ width })}
          class="flex h-8 flex-1 items-center justify-center rounded-md border {current.width ===
          width
            ? 'border-brand-500 bg-brand-50'
            : 'border-ink-200 hover:border-brand-300'}"
        >
          <span
            class="block w-6 rounded-full bg-ink-700"
            style:height="{Math.max(1, Math.min(10, width / (current.kind === 'pen' ? 1 : 3)))}px"
          ></span>
        </button>
      {/each}
    </div>
  {/if}

  <p class="text-xs text-ink-500">{t('Draw on the slide. Esc puts the pen down.')}</p>
  <button
    type="button"
    data-erase-all
    disabled={!inkOnSlide.length}
    onclick={() => editor.deleteElements(inkOnSlide)}
    class="flex items-center justify-center gap-2 rounded-lg border border-ink-200 py-2 text-xs font-semibold text-ink-600 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-600 disabled:opacity-40"
  >
    <Icon icon={Trash2} size={14} />
    {t('Erase all ink on the slide')}
  </button>
</div>
