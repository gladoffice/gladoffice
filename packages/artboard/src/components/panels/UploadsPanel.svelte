<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import { Clapperboard, Film, GalleryHorizontal, ImageUp, Music, Trash2 } from 'lucide'
  import type { MediaElement } from '../../types'
  import { mediaAccept } from '../../media/media'
  import { mediaTypeOf } from '../../media/import'
  import { importMedia } from '../import-media'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { resolveKind } from '../../export/html/kind'
  import { importImageFile, importLottieFile } from '../../export/images'
  import { isJsonFile, isSvgFile, libraryAssetText } from '../../media/artwork'
  import { fromBase64 } from '@gladoffice/platform/base64'
  import { uid } from '../../utils/id'
  import { insertElements } from '../actions'
  import {
    IMAGE_DRAG_MIME,
    fillWithVideo,
    pictureStart,
    placePicture,
    selectedPlaceholderId,
  } from '../canvas/placeholders'
  import { getEditorConfig } from '../config'
  import { errorToast, toast } from '../overlays.svelte'
  import { isVideo } from '../../video/model'
  import type { ImportNote } from '../../export/hyperframes/read'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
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
        // a file the browser cannot read is a refusal, not an error: a plain toast
        const media = await importMedia(file, editor.doc.width)
        if (media)
          imported.push({
            id: uid(),
            src: media.src,
            aspect: media.width / media.height || 1,
            addedAt: Date.now(),
            media,
          })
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

  /** an uploaded library asset (its file as a data URL) inserted as native elements */
  const placeUpload = async (item: UploadItem) => {
    const from = pictureStart()
    try {
      const { placeAssetMarkup } = await import('../../media/svgAssets')
      placeAssetMarkup(
        new TextDecoder().decode(fromBase64(item.src.slice(item.src.indexOf(',') + 1))),
        {},
        from,
      )
    } catch (error) {
      errorToast(t('Could not import {name}', { name: '' }), error)
    }
  }

  // photos as pages of their own, a video's cut to its music (docs/spec/photo-film.md)
  let photosInput = $state<HTMLInputElement>()
  let laying = $state(false)
  const laysPhotos = $derived(!['site', 'app'].includes(resolveKind(editor.doc)))
  const layPhotos = async (files: File[]) => {
    laying = true
    try {
      await (await import('../photos-to-pages')).photosToPages(files)
    } catch (error) {
      errorToast(error instanceof Error ? error.message : String(error), error)
    } finally {
      laying = false
    }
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
    if (item.asset) return void placeUpload(item)
    placePicture(item.src, item.aspect)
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
      data-command="panel.uploads.Upload"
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
    {#if laysPhotos}
      <button
        type="button"
        title={isVideo(editor.doc)
          ? t('Scenes cut on the beat of the music, in colors from the photos')
          : t('Pages with the photos as large as they fit, in colors from the photos')}
        disabled={laying}
        onclick={() => photosInput?.click()}
        class="wide-button photos-button"
        data-photos-to-pages
        data-command="panel.uploads.photos"
      >
        <Icon icon={GalleryHorizontal} size={14} />
        {laying
          ? t('Working…')
          : isVideo(editor.doc)
            ? t('Photos and music to video…')
            : t('Photos to pages…')}
      </button>
      <input
        bind:this={photosInput}
        type="file"
        accept="image/*"
        multiple
        data-photos-input
        data-command="panel.uploads.photos"
        class="uploads-input"
        onchange={(e) => {
          // a copy: the input's own list empties when it is reset
          const files = [...(e.currentTarget.files ?? [])]
          e.currentTarget.value = ''
          if (files.length) void layPhotos(files)
        }}
      />
    {/if}
  </div>

  {#if items.length === 0}
    <div class="artboard-panel-empty">
      {t('Your uploaded images, video and audio will appear here.')}
    </div>
  {:else}
    <div class="uploads">
      {#each items as item, index (item.id)}
        <div
          role="button"
          tabindex="0"
          class="upload"
          data-upload={item.media?.kind ?? 'image'}
          data-command="panel.uploads.insert"
          aria-label={item.media
            ? `${item.media.kind === 'video' ? t('Video') : t('Audio')}${item.media.name ? `: ${item.media.name}` : ''}`
            : `${t('Image')} ${index + 1}`}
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
            // not a key of the Remove button inside
            if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
            e.preventDefault()
            placeImage(item)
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
        class="wide-button"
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

  .remove:focus-visible {
    opacity: 100%;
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

  .wide-button {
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

  .photos-button {
    margin-top: 0.5rem;
  }

  .wide-button:disabled {
    cursor: default;
    opacity: 0.5;
  }

  @media (hover: hover) {
    .wide-button:not(:disabled):hover {
      background-color: var(--color-ink-50);
    }
  }
</style>
