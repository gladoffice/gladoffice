<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { ImageUp, Trash2 } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { createImage } from '../../utils/factory'
  import { importImageFile } from '../../export/images'
  import { uid } from '../../utils/id'
  import { designScale, insertElements } from '../actions'
  import { IMAGE_DRAG_MIME, selectedPlaceholderId } from '../canvas/placeholders'
  import { getEditorConfig } from '../config'
  import { errorToast } from '../overlays.svelte'
  import Icon from '../ui/Icon.svelte'
  import { DRAG_MIME } from './dragData'

  /** User image uploads, kept in the host's storage (this session only without one). */
  const UPLOADS_KEY = 'artboard.uploads'
  const { storage } = getEditorConfig()
  const MAX_UPLOADS = 60

  interface UploadItem {
    id: string
    src: string
    aspect: number
    addedAt: number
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

  const importFiles = async (files: Iterable<File>) => {
    const imported: UploadItem[] = []
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue
      try {
        const { src, aspect } = await importImageFile(file)
        imported.push({ id: uid(), src, aspect, addedAt: Date.now() })
      } catch (error) {
        errorToast(t('Could not import {name}', { name: file.name }), error)
      }
    }
    if (imported.length) save([...imported.reverse(), ...items].slice(0, MAX_UPLOADS))
  }

  const placeImage = (item: UploadItem) => {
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
      title={t('Upload images')}
      onclick={() => fileInput?.click()}
      class="flex w-full flex-col items-center gap-1.5 rounded-xl border-2 border-dashed p-4 text-center transition-colors {dragOver
        ? 'border-brand-400 bg-brand-50/60 text-brand-600'
        : 'border-ink-200 text-ink-500 hover:border-brand-400 hover:bg-brand-50/40 hover:text-brand-600'}"
    >
      <Icon icon={ImageUp} size={16} />
      <span class="text-xs font-semibold">{t('Upload images')}</span>
      <span class="text-[10px] text-ink-400">{t('or drop files here')}</span>
    </button>
    <input
      bind:this={fileInput}
      type="file"
      accept="image/*"
      multiple
      class="hidden"
      onchange={(e) => {
        if (e.currentTarget.files?.length) void importFiles(e.currentTarget.files)
        e.currentTarget.value = ''
      }}
    />
  </div>

  {#if items.length === 0}
    <div class="px-6 py-10 text-center text-xs text-ink-400">
      {t('Your uploaded images will appear here.')}
    </div>
  {:else}
    <div class="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2 p-3">
      {#each items as item (item.id)}
        <div
          role="button"
          tabindex="0"
          class="group relative cursor-pointer"
          draggable="true"
          ondragstart={(e) => {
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
          <img
            src={item.src}
            alt=""
            draggable="false"
            class="aspect-square w-full rounded-lg border border-ink-100 object-cover"
          />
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
</div>
