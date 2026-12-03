<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // The picture, SVG asset and sound libraries over the shell (docs/spec/libraries.md, 1 and
  // 7): one dialog in the gallery frame that loads the view it shows when it first shows it.
  // A chosen item does what the mode dropdown at the right of the view's title says (New file
  // or Insert into a tab; libraries.md, 3; library-choose.ts). Loaded on first open; the
  // template gallery's dialog frame, in the artboard chrome's colours.
  import '@gladoffice/artboard/styles.css'
  import '@gladoffice/ui/gallery-dialog.css'
  import type { Component } from 'svelte'
  import type { OfficeFile } from '@gladoffice/platform'
  import type { SvgAsset } from '@gladoffice/svg/samples'
  import type { pictureFile } from '@gladoffice/image-editor/library-file'
  import GalleryFilterSelect from '@gladoffice/ui/svelte/GalleryFilterSelect.svelte'
  import { canInsertLibrary, libraryAddress, type OverlayLibrary } from '../libraries'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { chooseLibraryItem, type LibraryChoice } from '../lib/library-choose'
  import {
    libraries,
    libraryChosen,
    libraryClosed,
    libraryModeChanged,
    libraryViewChanged,
  } from '../lib/libraries.svelte'
  import { notify } from '../lib/notices.svelte'
  import { theme } from '../lib/theme.svelte'
  import { createTab, workspace } from '../lib/workspace.svelte'
  import { svgAssetFile } from '../svg-assets'

  type PicturePick = Parameters<typeof pictureFile>[0]

  // each view is a chunk of its own, loaded when its library first shows
  const loaders: Record<OverlayLibrary, () => Promise<{ default: unknown }>> = {
    pictures: () => import('@gladoffice/image-editor/library'),
    'svg-assets': () => import('@gladoffice/svg/asset-picker'),
    sounds: () => import('@gladoffice/audio/sound-library'),
  }
  const names: Record<OverlayLibrary, () => string> = {
    pictures: () => t('libraryPictures'),
    'svg-assets': () => t('librarySvgAssets'),
    sounds: () => t('librarySounds'),
  }
  let views = $state<Partial<Record<OverlayLibrary, Component<any>>>>({})
  let dialog = $state<HTMLDialogElement>()
  /** the item being fetched: its card shows busy, the others wait */
  let busy = $state<string | null>(null)

  const view = $derived(libraries.view)
  const View = $derived(view && views[view.library])

  $effect(() => {
    const library = view?.library
    if (!library || views[library]) return
    loaders[library]()
      .then((module) => (views[library] = module.default as Component))
      .catch((error: unknown) => {
        libraryClosed()
        notify(() => t('libraryLoadFailed', { error: String(error) }), true)
      })
  })
  $effect(() => {
    if (view && dialog && !dialog.open) dialog.showModal()
  })

  /** A chosen item as a new document: its tab, named after it, whose first save asks where. */
  function newDocument(kind: 'image' | 'svg' | 'audio', file: OfficeFile) {
    const tab = createTab(kind, file)
    tab.saveAsFirst = true
    return tab
  }

  const choices = {
    pictures: (pick: PicturePick): LibraryChoice => {
      const file = () =>
        import('@gladoffice/image-editor/library-file').then((m) => m.pictureFile(pick))
      const into = view?.into
      return {
        editor: 'image',
        name: pick.title ?? pick.name,
        load: async () => {
          const picture = await file()
          return () => newDocument('image', picture)
        },
        insert: async () => ({
          library: 'pictures',
          file: await file(),
          ...(pick.title ? { name: pick.title } : {}),
          ...(into ? { into } : {}),
        }),
      }
    },
    'svg-assets': (asset: SvgAsset): LibraryChoice => ({
      editor: 'svg',
      name: asset.name,
      load: async () => {
        const file = await svgAssetFile(asset)
        return () => newDocument('svg', file)
      },
      insert: async () => ({
        library: 'svg-assets',
        file: await svgAssetFile(asset),
        ...(asset.pack ? { pack: asset.pack } : {}),
      }),
    }),
    sounds: ({ id, name }: { id: string; name: string }): LibraryChoice => ({
      editor: 'audio',
      name,
      load: async () => {
        const { soundFile } = await import('@gladoffice/audio/sound-file')
        const file = await soundFile(id as Parameters<typeof soundFile>[0], name)
        return () => newDocument('audio', file)
      },
      insert: async () => ({ library: 'sounds', sound: id, name }),
    }),
  }

  async function choose(key: string, choice: LibraryChoice): Promise<void> {
    if (busy || !view) return
    busy = key
    try {
      await chooseLibraryItem(choice, view, libraryChosen)
    } catch {
      notify(() => t('libraryItemFailed', { name: choice.name }), true)
    } finally {
      busy = null
    }
  }

  /** each rail entry's address: the library on that category, with the search and type kept */
  const href = (category: string | undefined) =>
    view
      ? libraryAddress({
          library: view.library,
          ...(category ? { category } : {}),
          query: view.query,
          type: view.type,
        })
      : ''
  /** the mode dropdown's choices: New file, then every open tab that inserts these items */
  const modes = $derived(
    view
      ? [
          { value: '', label: t('libraryModeNew') },
          ...workspace.tabs
            .filter((tab) => canInsertLibrary(view.library, tab.kind))
            .map((tab) => ({ value: tab.id, label: t('libraryModeInsert', { name: tab.title }) })),
        ]
      : [],
  )

  const common = $derived({
    headingAside: mode,
    lang: currentLang(),
    category: view?.category,
    query: view?.query,
    href,
    onView: libraryViewChanged,
    busy,
  })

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

{#snippet mode()}
  <span class="library-mode" data-library-mode>
    <GalleryFilterSelect
      bind:value={() => view?.insert ?? '', (value) => libraryModeChanged(value || undefined)}
      options={modes}
      label={t('libraryMode')}
    />
  </span>
{/snippet}

<!-- Escape closes it from the keyboard; the backdrop click is the pointer's way out -->
<dialog
  id="library-dialog"
  class="shell-dialog gladoffice-dialog gallery-dialog library-dialog"
  data-library={view?.library}
  aria-label={view ? names[view.library]() : undefined}
  bind:this={dialog}
  onclose={libraryClosed}
  onclick={(event) => {
    if (outside(event)) dialog?.close()
  }}
>
  <!-- the view's heading names it -->
  <button
    data-close
    type="button"
    class="gladoffice-dialog-close gallery-dialog-close"
    aria-label={t('close')}
    onclick={() => dialog?.close()}
  ></button>
  <div class="gladoffice-artboard gallery-dialog-body" data-theme={theme.effective}>
    {#if view && View}
      {#key view.library}
        {#if view.library === 'pictures'}
          <View
            {...common}
            type={view.type}
            heading={names.pictures()}
            onpick={(pick: PicturePick) => choose(pick.name, choices.pictures(pick))}
          />
        {:else if view.library === 'svg-assets'}
          <View
            {...common}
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
              count: (count: number) => t('svgAssetsCount', { count }),
              style: t('svgAssetsStyle'),
              allStyles: t('svgAssetsAllStyles'),
              styles: {
                'flat-cut': t('svgAssetsStyleFlatCut'),
                'mono-line': t('svgAssetsStyleMonoLine'),
                'rounded-cartoon': t('svgAssetsStyleRoundedCartoon'),
                'shaded-game': t('svgAssetsStyleShadedGame'),
                humaaans: t('svgAssetsStyleHumaaans'),
                'open-peeps': t('svgAssetsStyleOpenPeeps'),
                'kenney-toon': t('svgAssetsStyleKenneyToon'),
                'kenney-shape': t('svgAssetsStyleKenneyShape'),
                pixel: t('svgAssetsStylePixel'),
              },
              categories: {
                people: t('svgAssetsCategoryPeople'),
                animals: t('svgAssetsCategoryAnimals'),
                objects: t('svgAssetsCategoryObjects'),
                vehicles: t('svgAssetsCategoryVehicles'),
                buildings: t('svgAssetsCategoryBuildings'),
                nature: t('svgAssetsCategoryNature'),
                symbols: t('svgAssetsCategorySymbols'),
                tiles: t('svgAssetsCategoryTiles'),
              },
            }}
            onpick={(asset: SvgAsset) => choose(asset.id, choices['svg-assets'](asset))}
          />
        {:else}
          <View
            {...common}
            onpick={(sound: { id: string; name: string }) =>
              choose(sound.id, choices.sounds(sound))}
          />
        {/if}
      {/key}
    {/if}
  </div>
</dialog>
