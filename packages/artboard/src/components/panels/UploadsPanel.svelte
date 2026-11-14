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
  import { isJsonFile, isSvgFile } from '../../media/artwork'
  import { uid } from '../../utils/id'
  import { designScale, insertElements } from '../actions'
  import { IMAGE_DRAG_MIME, selectedPlaceholderId } from '../canvas/placeholders'
  import { getEditorConfig } from '../config'
  import { errorToast, toast } from '../overlays.svelte'
  import { isVideo } from '../../video/model'
  import type { ImportNote } from '../../export/hyperframes/read'
  import Icon from '../ui/Icon.svelte'
  import { DRAG_MIME } from './dragData'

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
        imported.push({ id: uid(), src: placed.src, aspect: placed.aspect, addedAt: Date.now() })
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
  const loadAssets = () =>
    Promise.all([import('@gladoffice/svg/asset-picker'), import('../../media/svgAssets')])
  let assetsSource = $state<ReturnType<typeof loadAssets>>()
  const toggleAssets = () => {
    assetsOpen = !assetsOpen
    assetsSource ??= loadAssets()
  }
  const placeAsset = async (
    asset: { id: string; name: string; url: string },
    place: (asset: { id: string; name: string; url: string }) => Promise<string>,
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

  const placeImage = (item: UploadItem) => {
    if (item.media) {
      // a video's sound goes on its Music lane (docs/spec/video.md, 3, One place for sound)
      if (editor.soundToLane?.($state.snapshot(item.media))) return
      insertElements([{ ...structuredClone($state.snapshot(item.media)), id: uid() }])
      return
    }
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
  class="flex min-h-full flex-col"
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
  <div class="px-3 pt-1">
    <button
      type="button"
      title={t('Upload images, video or audio')}
      onclick={() => fileInput?.click()}
      class="flex w-full flex-col items-center gap-1.5 rounded-xl border-2 border-dashed p-4 text-center transition-colors {dragOver
        ? 'border-brand-400 bg-brand-50/60 text-brand-600'
        : 'border-ink-200 text-ink-500 hover:border-brand-400 hover:bg-brand-50/40 hover:text-brand-600'}"
    >
      <Icon icon={ImageUp} size={16} />
      <span class="text-xs font-semibold">{t('Upload images, video or audio')}</span>
      <span class="text-[10px] text-ink-400">{t('or drop files here')}</span>
    </button>
    <input
      bind:this={fileInput}
      type="file"
      accept="image/*,{mediaAccept()},.json,application/json"
      data-uploads-input
      multiple
      class="hidden"
      onchange={(e) => {
        if (e.currentTarget.files?.length) void importFiles(e.currentTarget.files)
        e.currentTarget.value = ''
      }}
    />
    <button
      type="button"
      aria-expanded={assetsOpen}
      onclick={toggleAssets}
      class="mt-2 flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-ink-200 py-2 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50"
      data-svg-assets-toggle
    >
      <Icon icon={Shapes} size={14} />
      {t('SVG assets')}
    </button>
    {#if assetsOpen && assetsSource}
      <div class="mt-2">
        {#await assetsSource then [{ default: AssetPicker }, { placeSvgAsset }]}
          <AssetPicker
            lang={locale.current}
            labels={{
              search: t('Search SVG assets'),
              empty: t('No SVG assets match your search'),
              failed: t('Could not load SVG assets'),
              loading: t('Loading SVG assets…'),
            }}
            busy={placingAsset}
            onpick={(asset) => void placeAsset(asset, placeSvgAsset)}
          />
        {:catch}
          <p class="py-2 text-center text-xs text-ink-400">{t('Could not load SVG assets')}</p>
        {/await}
      </div>
    {/if}
  </div>

  {#if items.length === 0}
    <div class="px-6 py-10 text-center text-xs text-ink-400">
      {t('Your uploaded images, video and audio will appear here.')}
    </div>
  {:else}
    <div class="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2 p-3">
      {#each items as item (item.id)}
        <div
          role="button"
          tabindex="0"
          class="group relative cursor-pointer"
          data-upload={item.media?.kind ?? 'image'}
          aria-label={item.media
            ? `${item.media.kind === 'video' ? t('Video') : t('Audio')}${item.media.name ? `: ${item.media.name}` : ''}`
            : undefined}
          draggable={!item.media}
          ondragstart={(e) => {
            if (item.media) return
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
            <img
              src={item.media?.poster ?? item.src}
              alt=""
              draggable="false"
              class="aspect-square w-full rounded-lg border border-ink-100 object-cover"
            />
          {:else}
            <div
              class="flex aspect-square w-full items-center justify-center rounded-lg border border-ink-100 bg-ink-50 text-ink-400"
            >
              <Icon icon={item.media.kind === 'video' ? Film : Music} size={32} />
            </div>
          {/if}
          {#if item.media}
            <span
              class="absolute bottom-1 left-1 flex items-center gap-1 rounded bg-surface/90 px-1.5 py-0.5 text-[10px] font-semibold text-ink-700 shadow-sm"
              data-upload-badge
            >
              <Icon icon={item.media.kind === 'video' ? Film : Music} size={11} />
              {item.media.kind === 'video' ? t('Video') : t('Audio')}
            </span>
          {/if}
          <button
            type="button"
            title={t('Remove upload')}
            aria-label={t('Remove upload')}
            onclick={(e) => {
              e.stopPropagation()
              save(items.filter((it) => it.id !== item.id))
            }}
            class="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-md bg-surface/90 text-ink-500 opacity-0 shadow-sm transition-opacity hover:text-danger group-hover:opacity-100"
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
      class="mt-auto px-3 pt-2 pb-3"
      role="group"
      aria-labelledby="uploads-developers"
      data-developer-formats
    >
      <div id="uploads-developers" class="mb-1.5 text-[11px] font-semibold text-ink-500">
        {t('For developers')}
      </div>
      <button
        type="button"
        title={t('Import HyperFrames composition')}
        onclick={() => compositionInput?.click()}
        class="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-ink-200 py-2 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50"
        data-import-hyperframes
      >
        <Icon icon={Clapperboard} size={14} />
        {t('Import HyperFrames composition')}
      </button>
      <input
        bind:this={compositionInput}
        type="file"
        accept=".html,.htm,.zip,text/html,application/zip"
        data-hyperframes-input
        class="hidden"
        onchange={(e) => {
          const file = e.currentTarget.files?.[0]
          if (file) void importComposition(file)
          e.currentTarget.value = ''
        }}
      />
    </div>
  {/if}
</div>
