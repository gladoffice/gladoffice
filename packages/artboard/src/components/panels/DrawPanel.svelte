<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Eraser, Highlighter, PenLine, Trash2 } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { ui } from '../uiState.svelte'
  import {
    HIGHLIGHTER_WIDTHS,
    PEN_COLORS,
    PEN_WIDTHS,
    READY_PENS,
    penWidthName,
    type Pen,
  } from '../../utils/ink'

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
<div class="draw-panel" data-draw-panel onkeydown={onKeyDown}>
  <div class="section">{t('Pens')}</div>
  <div class="pens">
    {#each pens as pen, i (i)}
      <button
        type="button"
        data-pen={i}
        data-command="panel.draw.pen.{i}"
        aria-pressed={active === i}
        title={t(pen.kind === 'pen' ? 'Pen' : 'Highlighter')}
        aria-label={t(pen.kind === 'pen' ? 'Pen' : 'Highlighter')}
        onclick={() => pick(i)}
        class="pen"
        class:on={active === i}
      >
        <span style:color={pen.color} class="pen-icon">
          <Icon icon={pen.kind === 'pen' ? PenLine : Highlighter} size={20} />
        </span>
      </button>
    {/each}
    <button
      type="button"
      data-eraser
      data-command="panel.draw.Eraser"
      aria-pressed={ui.pen === 'eraser'}
      title={t('Eraser')}
      aria-label={t('Eraser')}
      onclick={() => {
        ui.pen = ui.pen === 'eraser' ? null : 'eraser'
        ui.drawShape = null
      }}
      class="pen eraser"
      class:on={ui.pen === 'eraser'}
    >
      <Icon icon={Eraser} size={20} />
    </button>
  </div>

  {#if current}
    <div class="section">{t('Color')}</div>
    <div class="swatches">
      {#each PEN_COLORS as { color, name } (color)}
        <button
          type="button"
          data-pen-color={color}
          data-command="panel.draw.color.{name}"
          aria-label={t(name)}
          aria-pressed={current.color === color}
          onclick={() => change({ color })}
          class="swatch"
          class:on={current.color === color}
          style:background={color}
        ></button>
      {/each}
    </div>
    <div class="section">
      {t('Thickness')}
    </div>
    <div class="widths">
      {#each current.kind === 'pen' ? PEN_WIDTHS : HIGHLIGHTER_WIDTHS as width (width)}
        <button
          type="button"
          data-pen-width={width}
          data-command="panel.draw.width.{width}"
          aria-label={penWidthName(width)}
          aria-pressed={current.width === width}
          onclick={() => change({ width })}
          class="width"
          class:on={current.width === width}
        >
          <span
            class="stroke"
            style:height="{Math.max(1, Math.min(10, width / (current.kind === 'pen' ? 1 : 3)))}px"
          ></span>
        </button>
      {/each}
    </div>
  {/if}

  <p class="hint">{t('Draw on the slide. Esc puts the pen down.')}</p>
  <button
    type="button"
    data-erase-all
    data-command="panel.draw.Erase all ink on the slide"
    disabled={!inkOnSlide.length}
    onclick={() => editor.deleteElements(inkOnSlide)}
    class="erase-all"
  >
    <Icon icon={Trash2} size={14} />
    {t('Erase all ink on the slide')}
  </button>
</div>

<style>
  .draw-panel {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding-inline: 0.75rem;
    padding-bottom: 1rem;
  }

  .section {
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.025em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }

  .pens {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .pen {
    display: flex;
    height: 2.5rem;
    width: 2.5rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .eraser {
    color: var(--color-ink-600);
  }

  .pen-icon {
    filter: drop-shadow(0 1px 2px var(--ab-black-15));
  }

  .swatches {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 0.375rem;
  }

  .swatch {
    height: 1.75rem;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
  }

  .swatch.on {
    border-color: var(--color-brand-500);
    box-shadow: 0 0 0 2px var(--color-brand-200);
  }

  .widths {
    display: flex;
    gap: 0.375rem;
  }

  .width {
    display: flex;
    height: 2rem;
    flex: 1;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
  }

  .pen.on,
  .width.on {
    border-color: var(--color-brand-500);
    background-color: var(--color-brand-50);
  }

  @media (hover: hover) {
    .pen:not(.on):hover,
    .width:not(.on):hover {
      border-color: var(--color-brand-300);
    }
  }

  .stroke {
    display: block;
    width: 1.5rem;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-ink-700);
  }

  .hint {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-500);
  }

  .erase-all {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-600);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .erase-all:hover {
      border-color: var(--color-brand-300);
      color: var(--color-brand-600);
      background-color: var(--color-brand-50);
    }
  }
</style>
