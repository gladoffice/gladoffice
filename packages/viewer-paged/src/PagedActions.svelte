<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * The DjVu & XPS viewer's controls in the File row (docs/spec/viewers.md, Fixed-page
   * documents › Page view): previous and next page, the page field with the count, zoom
   * out, zoom in and Fit width, as the SVG family's toolbar buttons (shell.md, Editor
   * families).
   */
  import { typedNumber } from '@gladoffice/platform/digits'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { ChevronDown, ChevronUp, MoveHorizontal, ZoomIn, ZoomOut } from 'lucide'
  import { text, type Key } from './i18n'
  import type { PagedUi } from './viewer.svelte'

  let { ui }: { ui: PagedUi } = $props()

  const t = (key: Key, params?: Record<string, string | number>) =>
    text(ui.strings, ui.lang, key, params)

  function go(event: Event) {
    const input = event.currentTarget as HTMLInputElement
    const page = typedNumber(input.value)
    if (page) ui.view?.goTo(Math.trunc(page.value))
    input.value = String(ui.page)
  }
</script>

{#snippet tool(
  label: string,
  icon: typeof ZoomIn,
  data: string,
  run: () => void,
  extra: { disabled?: boolean; pressed?: boolean } = {},
)}
  <button
    type="button"
    class="gladoffice-tool-button"
    {...{ [`data-pv-${data}`]: '' }}
    aria-label={label}
    title={label}
    disabled={extra.disabled}
    aria-pressed={extra.pressed}
    onclick={run}
  >
    <Icon {icon} size={16} />
  </button>
{/snippet}

{@render tool(t('previousPage'), ChevronUp, 'prev', () => ui.view?.goTo(ui.page - 1), {
  disabled: ui.page <= 1,
})}
{@render tool(t('nextPage'), ChevronDown, 'next', () => ui.view?.goTo(ui.page + 1), {
  disabled: ui.page >= ui.count,
})}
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
<span class="gladoffice-tool-separator" aria-hidden="true"></span>
{@render tool(t('zoomOut'), ZoomOut, 'zoom-out', () => ui.view?.zoomOut())}
{@render tool(t('zoomIn'), ZoomIn, 'zoom-in', () => ui.view?.zoomIn())}
{@render tool(t('fitWidth'), MoveHorizontal, 'fit', () => ui.view?.fitWidth(), {
  pressed: ui.fit,
})}

<style>
  .pa-page {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    margin-inline: var(--space-1);
    color: var(--text-muted);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
  }
  .pa-field {
    box-sizing: border-box;
    width: 4em;
    height: var(--control-height);
    padding: 0 var(--space-1);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--bg-content);
    color: var(--text);
    font: inherit;
    text-align: end;
  }
</style>
