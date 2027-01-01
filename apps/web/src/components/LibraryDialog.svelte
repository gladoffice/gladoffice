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
  import { showModalWhen } from '@gladoffice/ui/show-modal'
  import type { OfficeFile } from '@gladoffice/platform'
  import type { SvgAsset } from '@gladoffice/svg/samples'
  import type { pictureFile } from '@gladoffice/image-editor/library-file'
  import GalleryFilterSelect from '@gladoffice/ui/svelte/GalleryFilterSelect.svelte'
  import { plainClick } from '@gladoffice/ui/plain-click'
  import { FEATURE_SVG } from '@gladoffice/platform/features'
  import { libraryAddress, SWITCH_LIBRARIES, switchedView, type OverlayLibrary } from '../libraries'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import '../i18n/en-late'
  import { chooseLibraryItem, pictureInsert, type LibraryChoice } from '../lib/library-choose'
  import {
    libraries,
    libraryChosen,
    libraryClosed,
    libraryModeChanged,
    librarySwitched,
    libraryViewChanged,
    receives,
    takes,
  } from '../lib/libraries.svelte'
  import { notify } from '../lib/notices.svelte'
  import { theme } from '../lib/theme.svelte'
  import { createTab, workspace } from '../lib/workspace.svelte'

  const switchNames: Partial<Record<OverlayLibrary, () => string>> = {
    pictures: () => t('librarySwitchPictures'),
    'svg-assets': () => t('librarySwitchSvg'),
  }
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
  /** the item being fetched and its opening's ticket: its card shows busy, the others wait */
  // raw: `finally` compares it with the object it set (a deep proxy would never be equal)
  let busy = $state.raw<{ key: string; ticket: number } | null>(null)

  const view = $derived(libraries.view)
  const View = $derived(view && views[view.library])

  $effect(() => {
    const library = view?.library
    if (!library || views[library]) return
    loaders[library]()
      .then((module) => (views[library] = module.default as Component))
      .catch((error: unknown) => {
        // only while that library still shows: never closes one opened or switched to since
        if (libraries.view?.library !== library) return
        libraryClosed()
        notify(() => t('libraryLoadFailed', { error: String(error) }), true)
      })
  })
  $effect(() => {
    showModalWhen(dialog, view)
  })

  /** A chosen item as a new document: its tab, named after it, whose first save asks where. */
  function newDocument(kind: 'image' | 'svg' | 'audio', file: OfficeFile, show = true) {
    const tab = createTab(kind, file, undefined, show)
    tab.seedFromFile()
    return tab
  }

  const choices = {
    pictures: (pick: PicturePick): LibraryChoice => {
      const file = () =>
        import('@gladoffice/image-editor/library-file').then((m) => m.pictureFile(pick))
      const into = view?.into === 'background' ? view.into : undefined
      return {
        editor: 'image',
        name: pick.title ?? pick.name,
        load: async () => {
          const picture = await file()
          return (show?: boolean) => newDocument('image', picture, show)
        },
        // a pixel-art pick is placed sharp at a whole multiple of its size (libraries.md, 5)
        insert: async () => pictureInsert(await file(), pick, into),
      }
    },
    'svg-assets': (asset: SvgAsset): LibraryChoice => ({
      editor: 'svg',
      name: asset.name,
      load: async () => {
        const file = await svgAssetFile(asset)
        return (show?: boolean) => newDocument('svg', file, show)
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
        return (show?: boolean) => newDocument('audio', file, show)
      },
      insert: async () => ({
        library: 'sounds',
        sound: id,
        name,
        ...(view?.into === 'effect' ? { into: 'effect' } : {}),
      }),
    }),
  }

  async function choose(key: string, choice: LibraryChoice): Promise<void> {
    // a choice of an opening left since (its ticket void) holds no card busy
    if ((busy && busy.ticket === libraries.session) || !view) return
    // the choice's ticket: a library left while the item loaded (even if opened again
    // since) voids it, and a void choice does nothing at all (library-choose.ts)
    const ticket = libraries.session
    const valid = () => libraries.session === ticket
    const mine = { key, ticket }
    busy = mine
    try {
      await chooseLibraryItem(choice, view, libraryChosen, undefined, valid).catch(
        (error: unknown) => {
          // a failed download of a choice the user left says nothing (its ticket, 3)
          if (valid()) throw error
        },
      )
    } catch {
      notify(() => t('libraryItemFailed', { name: choice.name }), true)
    } finally {
      if (busy === mine) busy = null
    }
  }

  /** each rail entry's address: the library on that category, its search, filters and mode kept */
  const href = (category: string | undefined) => {
    if (!view) return ''
    const { category: _category, ...kept } = view
    return libraryAddress({ ...kept, ...(category ? { category } : {}) })
  }
  /** the mode dropdown's choices: New file, then every open tab that inserts these items */
  const modes = $derived(
    view
      ? [
          { value: '', label: t('libraryModeNew') },
          ...workspace.tabs
            .filter((tab) => receives(view.library, tab))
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
    busy: busy && busy.ticket === libraries.session ? busy.key : null,
  })

  /**
   * Close or the backdrop: the user left it at this moment, so a choice still loading is void
   * now (its ticket), not when the dialog's `close` event comes later; Escape does the same
   * in `cancel`
   */
  // closed while it is still on the page: one that is taken away open gives no focus back
  function close() {
    libraryClosed()
    dialog?.close()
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

{#snippet mode()}
  <span class="library-heading-controls">
    {#if view && FEATURE_SVG && SWITCH_LIBRARIES.includes(view.library)}
      <!-- the Pictures | SVG switch: the other library, same search and mode -->
      <span class="library-switch" role="group" aria-label={t('librarySwitch')} data-library-switch>
        {#each SWITCH_LIBRARIES as other (other)}
          <a
            href={libraryAddress(view.library === other ? view : switchedView(view, other, takes))}
            aria-current={view.library === other ? 'page' : undefined}
            data-library-switch-to={other}
            onclick={(event) => {
              if (!plainClick(event)) return
              event.preventDefault()
              librarySwitched(other)
            }}>{switchNames[other]?.()}</a
          >
        {/each}
      </span>
    {/if}
    <span class="library-mode" data-library-mode>
      <GalleryFilterSelect
        bind:value={() => view?.insert ?? '', (value) => libraryModeChanged(value || undefined)}
        options={modes}
        label={t('libraryMode')}
      />
    </span>
  </span>
{/snippet}

<!-- Escape closes it from the keyboard; the backdrop click is the pointer's way out -->
<dialog
  id="library-dialog"
  class="shell-dialog gladoffice-dialog gallery-dialog library-dialog"
  data-library={view?.library}
  aria-label={view ? names[view.library]() : undefined}
  bind:this={dialog}
  oncancel={close}
  onclose={libraryClosed}
  onclick={(event) => {
    if (outside(event)) close()
  }}
>
  <!-- the view's heading names it -->
  <button
    data-close
    type="button"
    class="gladoffice-dialog-close gallery-dialog-close"
    aria-label={t('close')}
    onclick={close}
  ></button>
  <div class="gladoffice-artboard gallery-dialog-body" data-theme={theme.effective}>
    {#if view && View}
      {#key view.library}
        {#if view.library === 'pictures'}
          <View
            {...common}
            type={view.type}
            color={view.color}
            heading={names.pictures()}
            onpick={(pick: PicturePick) => choose(pick.name, choices.pictures(pick))}
          />
        {:else if view.library === 'svg-assets'}
          <View
            {...common}
            color={view.color}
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
                isometric: t('svgAssetsStyleIsometric'),
                'hand-drawn': t('svgAssetsStyleHandDrawn'),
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

<style>
  /* the switch and the mode dropdown at the right of the view's title (libraries.md, 3) */
  .library-heading-controls {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .library-switch {
    display: inline-flex;
    border: 1px solid var(--color-ink-200, var(--border-strong));
    border-radius: 0.75rem;
    overflow: hidden;
  }
  .library-switch a {
    cursor: pointer;
    padding-inline: 0.75rem;
    padding-block: 0.4375rem;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--color-ink-700, var(--text));
    text-decoration: none;
  }
  .library-switch a + a {
    border-inline-start: 1px solid var(--color-ink-200, var(--border-strong));
  }
  .library-switch a[aria-current='page'] {
    background-color: var(--color-brand-50, var(--accent-soft, var(--bg-hover-subtle)));
    color: var(--color-brand-700, var(--accent-dark, var(--text)));
  }
  @media (hover: hover) {
    .library-switch a:not([aria-current='page']):hover {
      background-color: var(--color-ink-50, var(--bg-hover-subtle));
    }
  }
</style>
