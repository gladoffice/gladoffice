<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: Svelte port of IconsDialog.tsx. -->
<!-- Insert > Icons: a categorised, searchable gallery. A pick goes in as a
     transparent PNG through the picture pipeline. -->
<script lang="ts">
  import type { FluentIcon } from '@fluentui/react-icons'
  import { ICON_CATALOG, iconMarkup, rasterizeIcon } from '../../renderer/icon-catalog'
  import { getChrome } from '../context'
  import Dialog from './Dialog.svelte'

  // Icon colours are the inserted picture's content, not chrome.
  const COLORS = ['#333333', '#4472c4', '#ed7d31', '#70ad47', '#ffc000', '#c00000']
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
  let color = $state(COLORS[0]!)
  let busy = $state(false)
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
        chrome.actions.insertIcon(dataUrl, INSERT_SIZE, name)
        chrome.closeDialog()
      })
      .catch(() => (busy = false))
  }
</script>

<Dialog label={t('dlgIconsTitle')} className="icons-dialog" onClose={chrome.closeDialog}>
  <header>{t('dlgIconsTitle')}</header>
  <div class="icons-toolbar">
    <input type="search" bind:value={query} placeholder={t('dlgIconsSearch')} />
    <div class="icons-colors" role="radiogroup" aria-label={t('dlgIconsColor')}>
      {#each COLORS as candidate (candidate)}
        <button
          type="button"
          role="radio"
          aria-checked={candidate === color}
          class:active={candidate === color}
          style:background={candidate}
          data-tip={candidate}
          aria-label={candidate}
          onclick={() => (color = candidate)}
        ></button>
      {/each}
    </div>
  </div>
  {#if trimmed === ''}
    <nav class="dialog-tabs">
      {#each ICON_CATALOG as category, index (category.labelKey)}
        <button class:active={index === categoryIndex} onclick={() => (categoryIndex = index)}
          >{t(category.labelKey)}</button
        >
      {/each}
    </nav>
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
          {@html svgOf(entry.icon)}
        </button>
      {/each}
    </div>
    {#if shown.length === 0}<p class="dialog-note">{t('dlgIconsNoResults')}</p>{/if}
  </section>
  <div class="dialog-actions">
    <button class="secondary" onclick={chrome.closeDialog}>{t('dlgClose')}</button>
  </div>
</Dialog>
