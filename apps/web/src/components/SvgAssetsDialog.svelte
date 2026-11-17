<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // File › New from asset… in the SVG Vector editor and Home's SVG Vector card count
  // (docs/spec/svg-editor.md, SVG assets): the SVG assets; one opens in a new SVG tab.
  // In insert mode (the editor's Assets button) the picked asset's file goes back to the
  // editor instead. Loaded when it first opens. The template gallery's dialog and frame
  // (docs/spec/gallery-frame.md, The SVG assets picker), in the artboard chrome's colours.
  import '@gladoffice/artboard/styles.css'
  import '@gladoffice/ui/gallery-dialog.css'
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import AssetPicker from '@gladoffice/svg/asset-picker'
  import type { SvgAsset } from '@gladoffice/svg/samples'
  import { icon } from '../icons'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { notify } from '../lib/notices.svelte'
  import { theme } from '../lib/theme.svelte'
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
  class="shell-dialog gallery-dialog svg-assets-dialog"
  aria-label={t('svgAssets')}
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
  <!-- the frame's heading names it -->
  <button
    class="icon-button gallery-dialog-close"
    aria-label={t('close')}
    onclick={() => dialog?.close()}>{@html trustedHtml(icon('close'))}</button
  >
  <div class="gladoffice-artboard gallery-dialog-body" data-theme={theme.effective}>
    <AssetPicker
      lang={currentLang()}
      labels={{
        title: t('svgAssets'),
        search: t('svgAssetsSearch'),
        clear: t('svgAssetsClearSearch'),
        empty: t('svgAssetsEmpty'),
        failed: t('svgAssetsFailed'),
        loading: t('svgAssetsLoading'),
        categoriesTitle: t('svgAssetsCategories'),
        all: t('svgAssetsAll'),
        moving: t('svgAssetsMoving'),
        count: (count) => t('svgAssetsCount', { count }),
        style: t('svgAssetsStyle'),
        allStyles: t('svgAssetsAllStyles'),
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
  </div>
</dialog>
