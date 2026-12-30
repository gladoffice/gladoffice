<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Insert > Equation: LaTeX with a live MathML preview (the Docs LaTeX to OMML
     pipeline, rendered natively by the browser). Inserting rasterises the MathML
     to a transparent PNG for the picture pipeline. -->
<script lang="ts" module>
  import { latexToMathML } from '@gladoffice/math-latex/parse'
  import { isComposing } from '@gladoffice/ui/composing'
  import { latexErrorText } from '@gladoffice/ui/svelte/latex-error'
  import { MATH_STACK, mathPictureCss, useMathFont } from '@gladoffice/fonts'

  const PRESETS = [
    'A = \\pi r^2',
    'a^2 + b^2 = c^2',
    'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}',
    '(x+a)^n = \\sum_{k=0}^{n} \\binom{n}{k} x^k a^{n-k}',
    'e^x = 1 + \\frac{x}{1!} + \\frac{x^2}{2!} + \\frac{x^3}{3!} + \\cdots',
    'f(x) = a_0 + \\sum_{n=1}^{\\infty} \\left( a_n \\cos \\frac{n\\pi x}{L} + b_n \\sin \\frac{n\\pi x}{L} \\right)',
  ]
  /// As Docs draws equations; the hosted math font where the device has no Cambria Math.
  const MATH_FONT = MATH_STACK
  const FONT_PX = 30
  /// Rasterise at 2x and anchor at the measured CSS size: sharp on dense displays.
  const RASTER_SCALE = 2
  /// Glyphs (radicals, large operators) can paint slightly outside their box.
  const PADDING_PX = 4

  function mathmlOf(latex: string): ReturnType<typeof latexToMathML> {
    const out = latexToMathML(latex)
    // the browser's own `math { font-family: math }` would skip MATH_FONT
    return out && 'mathml' in out
      ? { mathml: out.mathml.replace(/<math(?=[\s>])/g, '<math style="font-family:inherit"') }
      : out
  }

  /// MathML paints inside <foreignObject> even in SVG-in-<img> mode. The subtree is
  /// XML-parsed, so <math> needs an explicit namespace or it renders as unknown.
  async function rasterizeMathml(mathml: string, width: number, height: number): Promise<string> {
    // the data: SVG sees no web font: it carries the math face the preview drew in
    const fontCss = await mathPictureCss()
    const namespaced = mathml.replace(
      /<math(?=[\s>])/g,
      '<math xmlns="http://www.w3.org/1998/Math/MathML"',
    )
    // The equation is picture content: black ink, whatever the UI theme.
    const style =
      `font-family:${MATH_FONT};font-size:${FONT_PX}px;color:#000;` +
      `display:inline-block;padding:${PADDING_PX}px`
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width * RASTER_SCALE}" ` +
      `height="${height * RASTER_SCALE}" viewBox="0 0 ${width} ${height}">` +
      (fontCss ? `<style>${fontCss}</style>` : '') +
      `<foreignObject width="${width}" height="${height}">` +
      `<div xmlns="http://www.w3.org/1999/xhtml" style="${style}">${namespaced}</div>` +
      `</foreignObject></svg>`
    return new Promise((resolve, reject) => {
      const image = new Image()
      image.onload = () => {
        const canvas = document.createElement('canvas')
        canvas.width = width * RASTER_SCALE
        canvas.height = height * RASTER_SCALE
        const context = canvas.getContext('2d')
        if (!context) {
          reject(new Error('canvas 2d context unavailable'))
          return
        }
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/png'))
      }
      image.onerror = () => reject(new Error('equation rasterization failed'))
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
    })
  }
</script>

<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { getChrome } from '../context'
  import Dialog from './Dialog.svelte'
  import { onDestroy } from 'svelte'

  const chrome = getChrome()
  const t = $derived(chrome.t)
  const presets = PRESETS.map((latex) => ({ latex, rendered: mathmlOf(latex) }))
  let latex = $state('')
  let busy = $state(false)
  let closed = false
  onDestroy(() => (closed = true))
  let previewNode: HTMLSpanElement | undefined = $state()
  const preview = $derived(mathmlOf(latex))
  void useMathFont()

  async function insert(): Promise<void> {
    if (busy || !preview || !('mathml' in preview) || !previewNode) return
    busy = true
    // The preview uses the raster's exact style, so its box is the raster's box.
    await document.fonts?.ready
    const rect = previewNode.getBoundingClientRect()
    const width = Math.ceil(rect.width) + PADDING_PX * 2
    const height = Math.ceil(rect.height) + PADDING_PX * 2
    rasterizeMathml(preview.mathml, width, height)
      .then((dataUrl) => {
        if (closed) return
        chrome.actions.insertEquation(dataUrl, width, height)
        chrome.closeDialog()
      })
      .catch(() => (busy = false))
  }
</script>

<Dialog
  label={t('dlgEquationTitle')}
  className="equation-dialog"
  onClose={chrome.closeDialog}
  title={t('dlgEquationTitle')}
>
  <section class="dialog-body">
    <div class="equation-presets">
      {#each presets as preset (preset.latex)}
        <button
          type="button"
          data-tip={preset.latex}
          aria-label={preset.latex}
          onclick={() => (latex = preset.latex)}
        >
          {#if preset.rendered && 'mathml' in preset.rendered}<span
              >{@html trustedHtml(preset.rendered.mathml)}</span
            >{/if}
        </button>
      {/each}
    </div>
    <input
      class="equation-latex"
      bind:value={latex}
      placeholder={t('dlgEquationPlaceholder')}
      aria-label={t('dlgEquationPlaceholder')}
      data-autofocus
      onkeydown={(event) => event.key === 'Enter' && !isComposing(event) && insert()}
    />
    <div class="equation-preview" role="status">
      {#if preview === null}
        <span class="dialog-note">{t('dlgEquationHint')}</span>
      {:else if 'error' in preview}
        <span class="equation-error">{latexErrorText(preview.error, latex, chrome.lang)}</span>
      {:else}
        <span
          bind:this={previewNode}
          style:font-family={MATH_FONT}
          style:font-size="{FONT_PX}px"
          style:display="inline-block">{@html trustedHtml(preview.mathml)}</span
        >
      {/if}
    </div>
  </section>
  <div class="gladoffice-dialog-actions">
    <button onclick={chrome.closeDialog}>{t('dlgCancel')}</button>
    <button
      class="gladoffice-dialog-primary"
      disabled={!preview || !('mathml' in preview) || busy}
      onclick={insert}>{t('dlgOk')}</button
    >
  </div>
</Dialog>
