<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Quality on Save As JPEG, WebP and AVIF (docs/spec/image-editor.md, Full picture
     editor → Formats): a slider 1–100 with the file size it makes, shown before the file is
     written. Loaded on the first such Save As. -->
<script lang="ts">
  import DialogHeader from '../DialogHeader.svelte'
  import type { DialogProps } from '../tools/context'

  let {
    ctx,
    close,
    start,
    measure,
    done,
  }: DialogProps & {
    /** the quality the slider starts at */
    start: number
    /** the size in bytes of the file at a quality */
    measure: (quality: number) => Promise<number>
    /** the quality chosen, or null (Cancel) */
    done: (quality: number | null) => void
  } = $props()

  // svelte-ignore state_referenced_locally
  let quality = $state(start)
  let bytes = $state<number | null>(null)
  let asked = 0
  // the size follows the slider; an older answer that comes late is dropped
  $effect(() => {
    const q = quality
    const ask = ++asked
    const timer = setTimeout(() => {
      measure(q).then(
        (n) => ask === asked && (bytes = n),
        () => ask === asked && (bytes = null),
      )
    }, 150)
    return () => clearTimeout(timer)
  })

  const size = (n: number) =>
    new Intl.NumberFormat(document.documentElement.lang || 'en', {
      style: 'unit',
      unit: n < 1024 * 1024 ? 'kilobyte' : 'megabyte',
      unitDisplay: 'short',
      maximumFractionDigits: 1,
    }).format(n < 1024 * 1024 ? n / 1024 : n / (1024 * 1024))

  export function ok() {
    done(quality)
  }
  export function cancel() {
    done(null)
  }

  function onkeydown(e: KeyboardEvent) {
    if (!(e.target as Element).closest('input') || (e.key !== 'Enter' && e.key !== 'Escape')) return
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Enter') ok()
    else cancel()
    close()
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="pe-quality" {onkeydown} data-pe-quality>
  <DialogHeader title={ctx.t('quality')} close={ctx.t('close')} onclose={() => (cancel(), close())} />
  <div class="pe-quality-body">
  <label
    ><input type="range" min="1" max="100" bind:value={quality} data-pe-quality-slider /><span class="pe-num">{quality}</span></label
  >
  <span class="pe-quality-size" data-pe-quality-size>{bytes === null ? '…' : ctx.t('fileSize', { size: size(bytes) })}</span>
  </div>
  <div class="gladoffice-dialog-actions">
    <button type="button" onclick={() => (cancel(), close())}>{ctx.t('cancel')}</button>
    <button type="button" class="gladoffice-dialog-primary" onclick={() => (ok(), close())} data-pe-quality-ok>{ctx.t('ok')}</button>
  </div>
</div>

<style>
  .pe-quality {
    min-width: 220px;
  }
  .pe-quality-body {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .pe-quality input {
    flex: 1;
  }
</style>
