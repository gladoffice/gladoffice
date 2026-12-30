<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Insert > Icons: a categorised, searchable gallery. A pick goes in as a
     transparent PNG through the picture pipeline. -->
<script lang="ts">
  import { tabList } from '@gladoffice/ui/tab-keys'
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import type { FluentIcon } from '@fluentui/react-icons'
  import { ICON_CATALOG, iconMarkup, rasterizeIcon } from '../../renderer/icon-catalog'
  import { getChrome } from '../context'
  import type { SheetsKey } from '../i18n'
  import Dialog from './Dialog.svelte'
  import { onDestroy } from 'svelte'

  // Icon colours are the inserted picture's content, not chrome.
  const COLORS: readonly (readonly [string, SheetsKey])[] = [
    ['#333333', 'appIconColorGray'],
    ['#4472c4', 'appIconColorBlue'],
    ['#ed7d31', 'appIconColorOrange'],
    ['#70ad47', 'appIconColorGreen'],
    ['#ffc000', 'appIconColorGold'],
    ['#c00000', 'appIconColorDarkRed'],
  ]
  /// Anchor size the picture pipeline uses (about 2 columns by 6 rows).
  const INSERT_SIZE = 128
  const markup = new Map<FluentIcon, string>()
  const svgOf = (icon: FluentIcon): string => {
    let svg = markup.get(icon)
    if (svg === undefined) markup.set(icon, (svg = iconMarkup(icon)))
    return svg
  }

  const chrome = getChrome()
  const t = $derived(chrome.t)
  let categoryIndex = $state(0)
  let query = $state('')
  let color = $state(COLORS[0]![0])
  let busy = $state(false)
  let closed = false
  onDestroy(() => (closed = true))
  const trimmed = $derived(query.trim().toLowerCase())
  const shown = $derived(
    trimmed === ''
      ? (ICON_CATALOG[categoryIndex]?.icons ?? [])
      : ICON_CATALOG.flatMap((category) =>
          category.icons.filter((entry) => entry.name.includes(trimmed)),
        ),
  )

  function pick(icon: FluentIcon, name: string): void {
    if (busy) return
    busy = true
    rasterizeIcon(icon, color)
      .then((dataUrl) => {
        if (closed) return
        chrome.actions.insertIcon(dataUrl, INSERT_SIZE, name)
        chrome.closeDialog()
      })
      .catch(() => (busy = false))
  }
</script>

<Dialog
  label={t('dlgIconsTitle')}
  className="icons-dialog"
  onClose={chrome.closeDialog}
  title={t('dlgIconsTitle')}
>
  <div class="icons-toolbar">
    <input
      type="search"
      bind:value={query}
      placeholder={t('dlgIconsSearch')}
      aria-label={t('dlgIconsSearch')}
    />
    <div class="icons-colors" role="radiogroup" aria-label={t('dlgIconsColor')}>
      {#each COLORS as [candidate, label] (candidate)}
        <button
          type="button"
          role="radio"
          aria-checked={candidate === color}
          class:active={candidate === color}
          style:background={candidate}
          data-tip={t(label)}
          aria-label={t(label)}
          onclick={() => (color = candidate)}
        ></button>
      {/each}
    </div>
  </div>
  {#if trimmed === ''}
    <div class="dialog-tabs" role="tablist" aria-label={t('dlgIconsTitle')} {@attach tabList}>
      {#each ICON_CATALOG as category, index (category.labelKey)}
        <button
          role="tab"
          aria-selected={index === categoryIndex}
          class:active={index === categoryIndex}
          onclick={() => (categoryIndex = index)}>{t(category.labelKey)}</button
        >
      {/each}
    </div>
  {/if}
  <section class="dialog-body">
    <div class="icons-grid" style:color>
      {#each shown as entry (entry.name)}
        <button
          type="button"
          disabled={busy}
          data-tip={entry.name}
          aria-label={entry.name}
          onclick={() => pick(entry.icon, entry.name)}
        >
          {@html trustedHtml(svgOf(entry.icon))}
        </button>
      {/each}
    </div>
    {#if shown.length === 0}<p class="dialog-note">{t('dlgIconsNoResults')}</p>{/if}
  </section>
  <div class="gladoffice-dialog-actions">
    <button onclick={chrome.closeDialog}>{t('dlgClose')}</button>
  </div>
</Dialog>
