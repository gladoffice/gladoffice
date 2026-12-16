<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { GIF_RATES, GIF_WIDTHS, type GifSettings } from './gif-settings'
  import type { Key } from './i18n'

  /**
   * Save As GIF's width and frame rate, asked after the shell's type chooser
   * (docs/spec/viewers.md, Video › Save As GIF options). `done(null)` on Cancel.
   */
  let {
    value,
    t,
    done,
  }: {
    value: GifSettings
    t: (key: Key, params?: Record<string, string>) => string
    done: (settings: GifSettings | null) => void
  } = $props()

  let width = $state(untrack(() => value.width))
  let fps = $state(untrack(() => value.fps))
  let first: { focus(options?: FocusOptions): void }

  onMount(() => first.focus())

  function keydown(event: KeyboardEvent) {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    done(null)
  }
</script>

<div class="vv-backdrop">
  <div
    class="vv-gif gladoffice-dialog gladoffice-form"
    role="dialog"
    aria-modal="true"
    aria-labelledby="vv-gif-title"
    tabindex="-1"
    data-vv-gif
    onkeydown={keydown}
  >
    <form
      onsubmit={(event) => {
        event.preventDefault()
        done({ width, fps })
      }}
    >
      <div class="gladoffice-dialog-header">
        <h2 class="gladoffice-dialog-title" id="vv-gif-title">{t('gifTitle')}</h2>
        <button
          data-close
          type="button"
          class="gladoffice-dialog-close"
          aria-label={t('close')}
          onclick={() => done(null)}
        ></button>
      </div>
      <div class="vv-gif-grid">
        <span id="vv-gif-width">{t('gifWidth')}</span>
        <Select
          bind:this={first}
          bind:value={width}
          labelledby="vv-gif-width"
          data-vv-gif-width
          options={GIF_WIDTHS.map((n) => ({ value: n, label: `${n} px` }))}
        />
        <span id="vv-gif-fps">{t('gifFrameRate')}</span>
        <Select
          bind:value={fps}
          labelledby="vv-gif-fps"
          data-vv-gif-fps
          options={GIF_RATES.map((n) => ({ value: n, label: t('gifFps', { n: String(n) }) }))}
        />
      </div>
      <div class="gladoffice-dialog-actions">
        <button type="button" onclick={() => done(null)}>{t('cancel')}</button>
        <button type="submit" class="gladoffice-dialog-primary" data-vv-gif-save>{t('save')}</button
        >
      </div>
    </form>
  </div>
</div>

<style>
  .vv-backdrop {
    position: absolute;
    inset: 0;
    z-index: 10;
    display: grid;
    place-items: center;
    background: var(--color-bg-overlay);
  }
  .vv-gif {
    min-width: 300px;
  }
  .vv-gif-grid {
    display: grid;
    grid-template-columns: auto 1fr;
    align-items: center;
    gap: var(--space-2) var(--space-3);
    font-size: var(--text-sm);
  }
</style>
