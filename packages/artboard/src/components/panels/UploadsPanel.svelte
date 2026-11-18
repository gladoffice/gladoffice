<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { Clapperboard, Film, ImageUp, Music, Shapes, Trash2 } from 'lucide'
  import type { MediaElement } from '../../types'
  import { mediaAccept } from '../../media/media'
  import { mediaFromFile, mediaTypeOf } from '../../media/import'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { locale } from '../../i18n/locale.svelte'
  import { createImage } from '../../utils/factory'
  import { importImageFile, importLottieFile } from '../../export/images'
  import { isJsonFile, isSvgFile, libraryAssetText } from '../../media/artwork'
  import { fromBase64 } from '@gladoffice/platform/base64'
  import { uid } from '../../utils/id'
  import { designScale, insertElements } from '../actions'
  import { IMAGE_DRAG_MIME, fillWithVideo, selectedPlaceholderId } from '../canvas/placeholders'
  import { getEditorConfig } from '../config'
  import { errorToast, toast } from '../overlays.svelte'
  import { isVideo } from '../../video/model'
  import type { ImportNote } from '../../export/hyperframes/read'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { DRAG_MIME } from './dragData'
  import { svgAssetPicker, type SvgAsset } from '../../host/capabilities'

  /**
   * User uploads, kept in the host's storage (this session only without one): pictures,
   * and video and audio clips (docs/spec/editors.md, Video and audio), which go in as
   * Insert › Video and Insert › Audio make them.
   */
  const UPLOADS_KEY = 'artboard.uploads'
  const { storage } = getEditorConfig()
  const MAX_UPLOADS = 60

  interface UploadItem {
    id: string
    src: string
    aspect: number
    addedAt: number
    /** a clip: the media element it inserts (`src` is then the clip's bytes) */
    media?: MediaElement
    /** an SVG library asset: it inserts as native elements (svg-asset-library.md, 11) */
    asset?: true
  }

  let items = $state.raw<UploadItem[]>([])
  let dragOver = $state(false)
  let fileInput = $state<HTMLInputElement>()

  $effect(() => {
    let alive = true
    storage
      ?.get<UploadItem[]>(UPLOADS_KEY, [])
      .then((list) => {
        if (alive && list.length) items = list
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  })

  const save = (next: UploadItem[]) => {
    items = next
    // storage full or unavailable — uploads still work for this session
    storage?.set(UPLOADS_KEY, next).catch(() => undefined)
  }

  // a HyperFrames composition (docs/spec/video.md, 5, Import): a video's new scene
  let compositionInput = $state<HTMLInputElement>()
  const isComposition = (file: File) => /\.(html?|zip)$/i.test(file.name)
  const noteText = (n: ImportNote): string =>
    n.kind === 'script'
      ? t(n.gsap ? 'Scripted motion (GSAP and other scripts)' : 'Scripts')
      : n.kind === 'lottie'
        ? t('Lottie animation: {name}', { name: n.name })
        : n.kind === 'canvas'
          ? t('Canvas drawing: {name}', { name: n.name })
          : n.kind === 'remote'
            ? t('Files from other sites ({count})', { count: n.count })
            : n.kind === 'cut'
              ? t('Repeats of {name}', { name: n.name })
              : `${n.name}: ${n.what}`
  const importComposition = async (file: File) => {
    try {
      const [{ importHyperFrames }, { withImportedScene }] = await Promise.all([
        import('../../export/hyperframes/import'),
        import('../../export/hyperframes/read'),
      ])
      const { doc, notes } = await importHyperFrames(file)
      const after = editor.doc.pages.length - 1
      editor.replaceDocument(withImportedScene(editor.doc, doc, after))
      editor.setPageIndex(after + 1)
      const items = [...new Set(notes.map(noteText))]
      toast(
        items.length
          ? t('Imported as a new scene. Left out: {items}', { items: items.join(', ') })
          : t('Imported as a new scene.'),
        { duration: items.length ? 8000 : 4000 },
      )
    } catch (error) {
      errorToast(t('This file holds no HyperFrames composition.'), error)
    }
  }

  const importFiles = async (list: Iterable<File>) => {
    const imported: UploadItem[] = []
    // a copy: the input's own list empties when it is reset, while this still reads it
    const files = [...list]
    for (const file of files) {
      if (isVideo(editor.doc) && isComposition(file)) {
        await importComposition(file)
        continue
      }
      if (mediaTypeOf(file)) {
        const media = await mediaFromFile(file, editor.doc.width).catch(() => null)
        if (media)
          imported.push({
            id: uid(),
            src: media.src,
            aspect: media.width / media.height || 1,
            addedAt: Date.now(),
            media,
          })
        // a file the browser cannot read is a refusal, not an error: a plain toast
        else toast(t('Could not import {name}', { name: file.name }))
        continue
      }
      const picture = file.type.startsWith('image/') || isSvgFile(file)
      // a Lottie animation becomes an animated SVG picture (docs/spec/svg-editor.md, Lottie)
      if (!picture && !isJsonFile(file)) {
        // a file of a kind the panel does not take (an .avi, a document) says so
        toast(t('Could not import {name}', { name: file.name }))
        continue
      }
      try {
        const placed = picture ? await importImageFile(file) : await importLottieFile(file)
        if (!placed) continue
        if ('warnings' in placed && placed.warnings)
          toast(t('Some parts of {name} could not be imported.', { name: file.name }))
        const asset = picture && (await libraryAssetText(file)) ? { asset: true as const } : {}
        imported.push({
          id: uid(),
          src: placed.src,
          aspect: placed.aspect,
          addedAt: Date.now(),
          ...asset,
        })
      } catch (error) {
        errorToast(t('Could not import {name}', { name: file.name }), error)
      }
    }
    if (imported.length) save([...imported.reverse(), ...items].slice(0, MAX_UPLOADS))
  }

  /**
   * The SVG assets source (docs/spec/svg-editor.md, SVG assets): the picker and the
   * manifest load when it first opens.
   */
  let assetsOpen = $state(false)
  let placingAsset = $state<string | null>(null)
  const loadAssets = () => Promise.all([svgAssetPicker(), import('../../media/svgAssets')])
  let assetsSource = $state<ReturnType<typeof loadAssets>>()
  const toggleAssets = () => {
    assetsOpen = !assetsOpen
    assetsSource ??= loadAssets()
  }
  const placeAsset = async (
    asset: Pick<SvgAsset, 'id' | 'name' | 'url' | 'pack'>,
    place: (asset: Pick<SvgAsset, 'id' | 'name' | 'url' | 'pack'>) => Promise<string>,
  ) => {
    placingAsset = asset.id
    try {
      await place(asset)
    } catch (error) {
      errorToast(t('Could not import {name}', { name: asset.name }), error)
    } finally {
      placingAsset = null
    }
  }

  /** an uploaded library asset (its file as a data URL) inserted as native elements */
  const placeUpload = async (asset: { url: string }) => {
    const { placeAssetMarkup } = await import('../../media/svgAssets')
    const svg = new TextDecoder().decode(fromBase64(asset.url.slice(asset.url.indexOf(',') + 1)))
    return placeAssetMarkup(svg)
  }

  const placeImage = (item: UploadItem) => {
    // a video fills the selected empty frame in place (docs/spec/video.md, 11, Slots)
    const frame = item.media?.kind === 'video' && selectedPlaceholderId()
    if (frame) return fillWithVideo(frame, $state.snapshot(item.media!))
    if (item.media) {
      // a video's sound goes on its Music lane (docs/spec/video.md, 3, One place for sound)
      if (editor.soundToLane?.($state.snapshot(item.media))) return
      insertElements([{ ...structuredClone($state.snapshot(item.media)), id: uid() }])
      return
    }
    if (item.asset) return void placeAsset({ id: item.id, name: '', url: item.src }, placeUpload)
    const placeholderId = selectedPlaceholderId()
    if (placeholderId) {
      editor.setImageSource([placeholderId], item.src, item.aspect)
      return
    }
    const width = Math.round(Math.min(480 * designScale(), editor.doc.width * 0.6))
    const height = Math.round(width / (item.aspect || 1))
    insertElements([createImage({ src: item.src, naturalAspect: item.aspect, width, height })])
  }
</script>

<div
  role="region"
  aria-label={t('Uploads')}
  data-file-drop
  class="uploads-panel"
  ondragover={(e) => {
    if (e.dataTransfer?.types.includes('Files')) {
      e.preventDefault()
      dragOver = true
    }
  }}
  ondragleave={() => (dragOver = false)}
  ondrop={(e) => {
    if (!e.dataTransfer?.files.length) return
    e.preventDefault()
    dragOver = false
    void importFiles(e.dataTransfer.files)
  }}
>
  <div class="upload-area">
    <button
      type="button"
      title={t('Upload images, video or audio')}
      onclick={() => fileInput?.click()}
      class="drop-zone"
      class:drag-over={dragOver}
    >
      <Icon icon={ImageUp} size={16} />
      <span class="drop-title">{t('Upload images, video or audio')}</span>
      <span class="drop-note">{t('or drop files here')}</span>
    </button>
    <input
      bind:this={fileInput}
      type="file"
      accept="image/*,{mediaAccept()},.json,application/json"
      data-uploads-input
      data-command="panel.uploads.Upload images, video or audio"
      multiple
      class="uploads-input"
      onchange={(e) => {
        if (e.currentTarget.files?.length) void importFiles(e.currentTarget.files)
        e.currentTarget.value = ''
      }}
    />
    <button
      type="button"
      aria-expanded={assetsOpen}
      onclick={toggleAssets}
      class="svg-assets-toggle"
      data-svg-assets-toggle
    >
      <Icon icon={Shapes} size={14} />
      {t('SVG assets')}
    </button>
    {#if assetsOpen && assetsSource}
      <div class="assets">
        {#await assetsSource then [{ default: AssetPicker }, { placeSvgAsset }]}
          <AssetPicker
            lang={locale.current}
            labels={{
              title: t('SVG assets'),
              search: t('Search SVG assets'),
              clear: t('Clear'),
              empty: t('No SVG assets match your search'),
              failed: t('Could not load SVG assets'),
              loading: t('Loading SVG assets…'),
              categoriesTitle: t('Categories'),
              all: t('All'),
              moving: t('Animated or rigged'),
              count: (count) => t('{count, plural, one {# asset} other {# assets}}', { count }),
              style: t('Style|design style'),
              allStyles: t('All styles'),
              styles: {
                'flat-cut': t('Flat cut-paper'),
                'mono-line': t('Mono-line'),
                'rounded-cartoon': t('Rounded cartoon'),
                'shaded-game': t('Shaded game'),
              },
              categories: {
                people: t('People'),
                animals: t('Animals'),
                objects: t('Objects'),
                vehicles: t('Vehicles'),
                buildings: t('Buildings'),
                nature: t('Nature'),
                symbols: t('Symbols|SVG asset category'),
              },
            }}
            busy={placingAsset}
            compact
            onpick={(asset) => void placeAsset(asset, placeSvgAsset)}
          />
        {:catch}
          <p class="assets-error">{t('Could not load SVG assets')}</p>
        {/await}
      </div>
    {/if}
  </div>

  {#if items.length === 0}
    <div class="artboard-panel-empty">
      {t('Your uploaded images, video and audio will appear here.')}
    </div>
  {:else}
    <div class="uploads">
      {#each items as item (item.id)}
        <div
          role="button"
          tabindex="0"
          class="upload"
          data-upload={item.media?.kind ?? 'image'}
          data-command="panel.uploads.insert"
          aria-label={item.media
            ? `${item.media.kind === 'video' ? t('Video') : t('Audio')}${item.media.name ? `: ${item.media.name}` : ''}`
            : undefined}
          draggable={!item.media && !item.asset}
          ondragstart={(e) => {
            // a clip, or a library asset (it goes in natively on a click)
            if (item.media || item.asset) return
            e.dataTransfer?.setData(
              DRAG_MIME,
              JSON.stringify({ kind: 'image', src: item.src, aspect: item.aspect }),
            )
            // readable during dragover, unlike the payload: lets placeholders light up
            e.dataTransfer?.setData(IMAGE_DRAG_MIME, '')
            if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy'
          }}
          onclick={() => placeImage(item)}
          onkeydown={(e) => {
            if (e.key === 'Enter') placeImage(item)
          }}
        >
          {#if !item.media || item.media.poster}
            <img src={item.media?.poster ?? item.src} alt="" draggable="false" class="thumb" />
          {:else}
            <div class="media-icon">
              <Icon icon={item.media.kind === 'video' ? Film : Music} size={32} />
            </div>
          {/if}
          {#if item.media}
            <span class="upload-badge" data-upload-badge>
              <Icon icon={item.media.kind === 'video' ? Film : Music} size={11} />
              {item.media.kind === 'video' ? t('Video') : t('Audio')}
            </span>
          {/if}
          <button
            type="button"
            title={t('Remove upload')}
            aria-label={t('Remove upload')}
            data-command="panel.uploads.Remove upload"
            onclick={(e) => {
              e.stopPropagation()
              save(items.filter((it) => it.id !== item.id))
            }}
            class="remove"
          >
            <Icon icon={Trash2} size={13} />
          </button>
        </div>
      {/each}
    </div>
  {/if}
  {#if isVideo(editor.doc)}
    <!-- for developers, apart at the panel's end (docs/spec/video.md, 4) -->
    <div
      class="developer-formats"
      role="group"
      aria-labelledby="uploads-developers"
      data-developer-formats
    >
      <div id="uploads-developers" class="developers-label">
        {t('For developers')}
      </div>
      <button
        type="button"
        title={t('Import HyperFrames composition')}
        onclick={() => compositionInput?.click()}
        class="import-hyperframes"
        data-import-hyperframes
        data-command="panel.uploads.Import HyperFrames composition"
      >
        <Icon icon={Clapperboard} size={14} />
        {t('Import HyperFrames composition')}
      </button>
      <input
        bind:this={compositionInput}
        type="file"
        accept=".html,.htm,.zip,text/html,application/zip"
        data-hyperframes-input
        data-command="panel.uploads.Import HyperFrames composition"
        class="uploads-input"
        onchange={(e) => {
          const file = e.currentTarget.files?.[0]
          if (file) void importComposition(file)
          e.currentTarget.value = ''
        }}
      />
    </div>
  {/if}
</div>

<style>
  .uploads-panel {
    display: flex;
    min-height: 100%;
    flex-direction: column;
  }

  .upload-area {
    padding-inline: 0.75rem;
    padding-top: 0.25rem;
  }

  .drop-zone {
    display: flex;
    width: 100%;
    flex-direction: column;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.75rem;
    border-style: dashed;
    border-width: 2px;
    padding: 1rem;
    text-align: center;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
    border-color: var(--color-ink-200);
    color: var(--color-ink-500);
  }

  .drop-zone.drag-over {
    border-color: var(--color-brand-400);
    background-color: color-mix(in oklab, var(--color-brand-50) 60%, transparent);
    color: var(--color-brand-600);
  }

  @media (hover: hover) {
    .drop-zone:not(.drag-over):hover {
      border-color: var(--color-brand-400);
      color: var(--color-brand-600);
      background-color: color-mix(in oklab, var(--color-brand-50) 40%, transparent);
    }
  }

  .drop-title {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
  }

  .drop-note {
    font-size: 10px;
    color: var(--color-ink-400);
  }

  .uploads-input {
    display: none;
  }

  .svg-assets-toggle {
    margin-top: 0.5rem;
    display: flex;
    width: 100%;
    cursor: pointer;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    border-radius: 0.75rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .svg-assets-toggle:hover {
      background-color: var(--color-ink-50);
    }
  }

  .assets {
    margin-top: 0.5rem;
  }

  .assets-error {
    padding-block: 0.5rem;
    text-align: center;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-400);
  }

  .uploads {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
    gap: 0.5rem;
    padding: 0.75rem;
  }

  .upload {
    position: relative;
    cursor: pointer;
  }

  .thumb {
    aspect-ratio: 1 / 1;
    width: 100%;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-100);
    object-fit: cover;
  }

  .media-icon {
    display: flex;
    aspect-ratio: 1 / 1;
    width: 100%;
    align-items: center;
    justify-content: center;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-ink-50);
    color: var(--color-ink-400);
  }

  .upload-badge {
    position: absolute;
    bottom: 0.25rem;
    left: 0.25rem;
    display: flex;
    align-items: center;
    gap: 0.25rem;
    border-radius: 0.25rem;
    background-color: color-mix(in oklab, var(--color-surface) 90%, transparent);
    padding-inline: 0.375rem;
    padding-block: 0.125rem;
    font-size: 10px;
    font-weight: 600;
    color: var(--color-ink-700);
    box-shadow:
      0 1px 3px 0 var(--ab-black-10),
      0 1px 2px -1px var(--ab-black-10);
  }

  .remove {
    position: absolute;
    top: 0.25rem;
    right: 0.25rem;
    display: flex;
    height: 1.5rem;
    width: 1.5rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    background-color: color-mix(in oklab, var(--color-surface) 90%, transparent);
    color: var(--color-ink-500);
    opacity: 0%;
    box-shadow:
      0 1px 3px 0 var(--ab-black-10),
      0 1px 2px -1px var(--ab-black-10);
    transition-property: opacity;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .upload:hover .remove {
      opacity: 100%;
    }

    .remove:hover {
      color: var(--color-danger);
    }
  }

  .developer-formats {
    margin-top: auto;
    padding-inline: 0.75rem;
    padding-top: 0.5rem;
    padding-bottom: 0.75rem;
  }

  .developers-label {
    margin-bottom: 0.375rem;
    font-size: 11px;
    font-weight: 600;
    color: var(--color-ink-500);
  }

  .import-hyperframes {
    display: flex;
    width: 100%;
    cursor: pointer;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    border-radius: 0.75rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .import-hyperframes:hover {
      background-color: var(--color-ink-50);
    }
  }
</style>
