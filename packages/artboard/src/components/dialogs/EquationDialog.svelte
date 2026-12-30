<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { untrack } from 'svelte'
  import { useMathFont } from '@gladoffice/fonts'
  import { editor, findElement } from '../../store/editorStore.svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  import { latexErrorText } from '@gladoffice/ui/svelte/latex-error'
  import { t } from '../../i18n'
  import { locale } from '../../i18n/locale.svelte'
  import { createImage } from '../../utils/factory'
  import { insertElements } from '../actions'
  import { errorToast } from '../overlays.svelte'
  import Modal from '../ui/Modal.svelte'
  import { ui } from '../uiState.svelte'
  import {
    EQUATION_PRESETS,
    MATH_FONT,
    MATH_PAD,
    MATH_PX,
    mathml,
    rasterizeMathml,
  } from './equation'

  /**
   * Insert › Equation (docs/spec/editors.md, Equations): common formulas, LaTeX and a live
   * preview. With an equation selected it edits that one (Update).
   */
  const open = $derived(ui.dialog === 'equation')
  /** the equation being edited, when one is selected */
  const editing = $derived.by(() => {
    if (!open || editor.selection.length !== 1) return null
    const el = findElement(editor.page, editor.selection[0]!)
    return el?.type === 'image' && el.equation !== undefined ? el : null
  })
  let latex = $state('')
  let busy = $state(false)
  /** counts the openings and closings: a picture drawn for an earlier one is dropped */
  let turn = 0
  let previewNode = $state<HTMLSpanElement>()
  const preview = $derived(mathml(latex))
  const presets = EQUATION_PRESETS.map((l) => ({ latex: l, rendered: mathml(l) }))

  // each opening starts from the selected equation, or empty
  $effect.pre(() => {
    turn++
    if (!open) return
    // a device without Cambria Math previews (and draws) in the hosted math font
    void useMathFont()
    untrack(() => (latex = editing?.equation ?? ''))
  })
  const close = () => {
    busy = false
    ui.dialog = null
  }

  async function apply() {
    if (busy || !preview || !('mathml' in preview) || !previewNode) return
    busy = true
    const mine = turn
    // the preview has the picture's style, so its box is the picture's box
    await document.fonts?.ready
    const rect = previewNode.getBoundingClientRect()
    const width = Math.ceil(rect.width) + MATH_PAD * 2
    const height = Math.ceil(rect.height) + MATH_PAD * 2
    try {
      const src = await rasterizeMathml(preview.mathml, width, height)
      if (turn !== mine) return
      const target = editing
      if (target) {
        // redrawn in place: as tall as it was, centred where it was
        const h = target.height
        const w = Math.round((h * width) / height)
        editor.updateElements([target.id], {
          src,
          equation: latex,
          naturalAspect: width / height,
          x: Math.round(target.x + (target.width - w) / 2),
          width: w,
        })
      } else {
        insertElements([
          createImage({ src, width, height, naturalAspect: width / height, equation: latex }),
        ])
      }
      close()
    } catch (error) {
      if (turn !== mine) return
      busy = false
      errorToast(t('Could not draw the equation'), error)
    }
  }
</script>

<Modal {open} onClose={close} title={t('Equation')} width={520}>
  <div class="equation-dialog" data-equation-dialog>
    <div class="presets">
      {#each presets as p (p.latex)}
        <button
          type="button"
          title={p.latex}
          aria-label={p.latex}
          class="preset"
          style:font-family={MATH_FONT}
          onclick={() => (latex = p.latex)}
        >
          {#if p.rendered && 'mathml' in p.rendered}{@html trustedHtml(p.rendered.mathml)}{/if}
        </button>
      {/each}
    </div>
    <input
      bind:value={latex}
      data-equation-latex
      data-command="dialog.equation.LaTeX"
      aria-label={t('LaTeX')}
      placeholder={t('Type LaTeX, e.g. a^2 + b^2 = c^2')}
      class="equation-latex"
      onkeydown={(e) => e.key === 'Enter' && !isComposing(e) && void apply()}
    />
    <div class="equation-preview" role="status" data-equation-preview>
      {#if preview === null}
        <span class="hint">{t('The formula shows here as you type.')}</span>
      {:else if 'error' in preview}
        <!-- the parser's own message is English: the UI says it, and where, in its language -->
        <span class="parse-error">{latexErrorText(preview.error, latex, locale.current)}</span>
      {:else}
        <span
          bind:this={previewNode}
          class="formula"
          style:font-family={MATH_FONT}
          style:font-size="{MATH_PX}px"
          style:display="inline-block">{@html trustedHtml(preview.mathml)}</span
        >
      {/if}
    </div>
    <div class="gladoffice-dialog-actions">
      <button type="button" onclick={close} data-command="dialog.equation.Cancel"
        >{t('Cancel')}</button
      >
      <button
        type="button"
        data-equation-apply
        disabled={!preview || !('mathml' in preview) || busy}
        class="gladoffice-dialog-primary"
        onclick={() => void apply()}>{editing ? t('Update') : t('Insert')}</button
      >
    </div>
  </div>
</Modal>

<style>
  .equation-dialog {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .presets {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.375rem;
  }

  .preset {
    display: flex;
    height: 3.5rem;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.5rem;
    color: var(--color-ink-800);
  }

  @media (hover: hover) {
    .preset:hover {
      background-color: var(--color-ink-50);
    }
  }

  .equation-latex {
    height: 2.25rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.5rem;
    font-family: var(--font-mono);
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
  }

  .equation-preview {
    display: flex;
    min-height: 6rem;
    align-items: center;
    justify-content: center;
    overflow: auto;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-100);
    padding: 0.75rem;
  }

  .hint {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-400);
  }

  .parse-error {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-danger);
  }

  .formula {
    color: var(--color-ink-900);
  }
</style>
