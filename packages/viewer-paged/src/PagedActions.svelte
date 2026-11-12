<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * The DjVu & XPS viewer's controls in the File row (docs/spec/viewers.md, Fixed-page
   * documents › Page view): previous and next page, the page field with the count, zoom
   * out, zoom in and Fit width.
   */
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { ChevronDown, ChevronUp, MoveHorizontal, ZoomIn, ZoomOut } from 'lucide'
  import { text, type Key } from './i18n'
  import type { PagedUi } from './viewer.svelte'

  let { ui }: { ui: PagedUi } = $props()

  const t = (key: Key, params?: Record<string, string | number>) =>
    text(ui.strings, ui.lang, key, params)

  function go(event: Event) {
    const input = event.currentTarget as HTMLInputElement
    const page = Number(input.value)
    if (Number.isFinite(page)) ui.view?.goTo(page)
    input.value = String(ui.page)
  }
</script>

<button
  type="button"
  class="pa-btn"
  data-pv-prev
  aria-label={t('previousPage')}
  title={t('previousPage')}
  disabled={ui.page <= 1}
  onclick={() => ui.view?.goTo(ui.page - 1)}
>
  <Icon icon={ChevronUp} size={16} />
</button>
<button
  type="button"
  class="pa-btn"
  data-pv-next
  aria-label={t('nextPage')}
  title={t('nextPage')}
  disabled={ui.page >= ui.count}
  onclick={() => ui.view?.goTo(ui.page + 1)}
>
  <Icon icon={ChevronDown} size={16} />
</button>
<label class="pa-page">
  <input
    class="pa-field"
    data-pv-page
    inputmode="numeric"
    aria-label={t('pageNumber')}
    value={ui.page}
    onchange={go}
    onkeydown={(event) => {
      if (event.key === 'Enter') go(event)
    }}
  />
  <span data-pv-count>{t('pageCount', { count: ui.count })}</span>
</label>
<button
  type="button"
  class="pa-btn"
  data-pv-zoom-out
  aria-label={t('zoomOut')}
  title={t('zoomOut')}
  onclick={() => ui.view?.zoomOut()}
>
  <Icon icon={ZoomOut} size={16} />
</button>
<button
  type="button"
  class="pa-btn"
  data-pv-zoom-in
  aria-label={t('zoomIn')}
  title={t('zoomIn')}
  onclick={() => ui.view?.zoomIn()}
>
  <Icon icon={ZoomIn} size={16} />
</button>
<button
  type="button"
  class="pa-btn"
  data-pv-fit
  aria-pressed={ui.fit}
  onclick={() => ui.view?.fitWidth()}
>
  <Icon icon={MoveHorizontal} size={16} />{t('fitWidth')}
</button>

<style>
  .pa-btn {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    height: var(--control-height);
    min-width: var(--control-height);
    justify-content: center;
    padding: 0 var(--space-2);
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: var(--text-sm);
    cursor: pointer;
  }
  .pa-btn:hover:not(:disabled) {
    background: var(--bg-hover);
  }
  .pa-btn:disabled {
    color: var(--text-muted);
    cursor: default;
  }
  .pa-btn[aria-pressed='true'] {
    background: var(--active-bg);
    border-color: var(--border);
  }
  .pa-page {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    color: var(--text-muted);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
  }
  .pa-field {
    width: 4em;
    height: var(--control-height);
    padding: 0 var(--space-1);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--bg-content);
    color: var(--text);
    font: inherit;
    text-align: right;
  }
</style>
