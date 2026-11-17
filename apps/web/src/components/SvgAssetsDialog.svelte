<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // File › New from asset… in the SVG Vector editor and Home's SVG Vector card count
  // (docs/spec/svg-editor.md, SVG assets): the SVG assets; one opens in a new SVG tab.
  // In insert mode (the editor's Assets button) the picked asset's file goes back to the
  // editor instead. Loaded when it first opens.
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import AssetPicker from '@gladoffice/svg/asset-picker'
  import type { SvgAsset } from '@gladoffice/svg/samples'
  import { icon } from '../icons'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { notify } from '../lib/notices.svelte'
  import { ui } from '../lib/ui.svelte'
  import { createTab } from '../lib/workspace.svelte'
  import { openSvgAsset, svgAssetFile } from '../svg-assets'

  let dialog = $state<HTMLDialogElement>()
  let busy = $state<string | null>(null)

  $effect(() => {
    if (ui.svgAssets && dialog && !dialog.open) dialog.showModal()
  })

  async function pick(asset: SvgAsset): Promise<void> {
    busy = asset.id
    try {
      const insert = ui.svgAssetInsert
      if (insert) {
        const file = await svgAssetFile(asset)
        ui.svgAssetInsert = undefined
        insert(file)
      } else await openSvgAsset(asset, (file) => createTab('svg', file))
      dialog?.close()
    } catch {
      notify(() => t('svgAssetOpenFailed', { name: asset.name }), true)
    } finally {
      busy = null
    }
  }
  // a click on the backdrop closes it
  const outside = (event: MouseEvent) => {
    const box = dialog?.getBoundingClientRect()
    return (
      event.target === dialog &&
      !!box &&
      (event.clientX < box.left ||
        event.clientX > box.right ||
        event.clientY < box.top ||
        event.clientY > box.bottom)
    )
  }
</script>

<!-- Escape closes it from the keyboard; the backdrop click is the pointer's way out -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_click_events_have_key_events -->
<dialog
  id="svg-assets-dialog"
  class="shell-dialog svg-assets-dialog"
  aria-labelledby="svg-assets-title"
  bind:this={dialog}
  onclose={() => {
    ui.svgAssets = false
    // closed without a pick: the editor's insert gets nothing
    ui.svgAssetInsert?.(null)
    ui.svgAssetInsert = undefined
  }}
  onclick={(event) => {
    if (outside(event)) dialog?.close()
  }}
>
  <div class="ai-dialog-heading">
    <h2 id="svg-assets-title">{t('svgAssets')}</h2>
    <button class="icon-button" aria-label={t('close')} onclick={() => dialog?.close()}
      >{@html trustedHtml(icon('close'))}</button
    >
  </div>
  <AssetPicker
    lang={currentLang()}
    labels={{
      search: t('svgAssetsSearch'),
      empty: t('svgAssetsEmpty'),
      failed: t('svgAssetsFailed'),
      loading: t('svgAssetsLoading'),
      style: t('svgAssetsStyle'),
      category: t('svgAssetsCategory'),
      allStyles: t('svgAssetsAllStyles'),
      allCategories: t('svgAssetsAllCategories'),
      styles: {
        'flat-cut': t('svgAssetsStyleFlatCut'),
        'mono-line': t('svgAssetsStyleMonoLine'),
        'rounded-cartoon': t('svgAssetsStyleRoundedCartoon'),
        'shaded-game': t('svgAssetsStyleShadedGame'),
      },
      categories: {
        people: t('svgAssetsCategoryPeople'),
        animals: t('svgAssetsCategoryAnimals'),
        objects: t('svgAssetsCategoryObjects'),
        vehicles: t('svgAssetsCategoryVehicles'),
        buildings: t('svgAssetsCategoryBuildings'),
        nature: t('svgAssetsCategoryNature'),
        symbols: t('svgAssetsCategorySymbols'),
      },
    }}
    {busy}
    onpick={(asset) => void pick(asset)}
  />
</dialog>

<style>
  .svg-assets-dialog {
    width: min(720px, calc(100vw - 32px));
    max-height: calc(100dvh - 64px);
    overflow: auto;
  }
</style>
