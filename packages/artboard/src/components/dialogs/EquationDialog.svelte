<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { untrack } from 'svelte'
  import { useMathFont } from '@gladoffice/fonts'
  import { editor, findElement } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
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
  let previewNode = $state<HTMLSpanElement>()
  const preview = $derived(mathml(latex))
  const presets = EQUATION_PRESETS.map((l) => ({ latex: l, rendered: mathml(l) }))

  // each opening starts from the selected equation, or empty
  $effect.pre(() => {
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
    // the preview has the picture's style, so its box is the picture's box
    await document.fonts?.ready
    const rect = previewNode.getBoundingClientRect()
    const width = Math.ceil(rect.width) + MATH_PAD * 2
    const height = Math.ceil(rect.height) + MATH_PAD * 2
    try {
      const src = await rasterizeMathml(preview.mathml, width, height)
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
      busy = false
      errorToast(t('Could not draw the equation'), error)
    }
  }
</script>

<Modal {open} onClose={close} title={t('Equation')} width={520}>
  <div class="flex flex-col gap-3" data-equation-dialog>
    <div class="grid grid-cols-2 gap-1.5">
      {#each presets as p (p.latex)}
        <button
          type="button"
          title={p.latex}
          aria-label={p.latex}
          class="flex h-14 items-center justify-center overflow-hidden rounded-lg border border-ink-200 px-2 text-ink-800 hover:bg-ink-50"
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
      aria-label={t('LaTeX')}
      placeholder={t('Type LaTeX, e.g. a^2 + b^2 = c^2')}
      class="h-9 rounded-lg border border-ink-200 bg-surface px-2 font-mono text-sm"
      onkeydown={(e) => e.key === 'Enter' && void apply()}
    />
    <div
      class="flex min-h-24 items-center justify-center overflow-auto rounded-lg border border-ink-100 p-3"
      data-equation-preview
    >
      {#if preview === null}
        <span class="text-xs text-ink-400">{t('The formula shows here as you type.')}</span>
      {:else if 'error' in preview}
        <!-- the parser's own message is English: the UI says it in its language -->
        <span class="text-xs text-danger">{t('This formula cannot be read. Check the LaTeX.')}</span
        >
      {:else}
        <span
          bind:this={previewNode}
          class="text-ink-900"
          style:font-family={MATH_FONT}
          style:font-size="{MATH_PX}px"
          style:display="inline-block">{@html trustedHtml(preview.mathml)}</span
        >
      {/if}
    </div>
    <div class="flex justify-end gap-2">
      <button
        type="button"
        class="rounded-lg border border-ink-200 px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-ink-50"
        onclick={close}>{t('Cancel')}</button
      >
      <button
        type="button"
        data-equation-apply
        disabled={!preview || !('mathml' in preview) || busy}
        class="rounded-lg bg-brand-600 px-4 py-1.5 text-xs font-semibold text-on-brand hover:bg-brand-700"
        onclick={() => void apply()}>{editing ? t('Update') : t('Insert')}</button
      >
    </div>
  </div>
</Modal>
