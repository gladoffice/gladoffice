<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { locale } from '../../i18n/locale.svelte'
  import type { ImageElement } from '../../types'
  import type { PictureChoice, PictureLibrary } from '../config'
  import { imageSlot, picturesShown } from '../../utils/pictureSlots'
  import { SIMILAR_STYLES } from '../../stylepicker/templatePictures'

  /**
   * Replace picture › For this style (docs/spec/editors.md, Pictures for a style): the
   * best pictures for the image as a slot of the document's style, loaded when shown.
   */
  let {
    img,
    pictures,
    onPick,
  }: {
    img: ImageElement
    pictures: PictureLibrary
    onPick: (choice: PictureChoice) => void
  } = $props()

  /** how many pictures the list offers */
  const COUNT = 12

  let list = $state.raw<PictureChoice[] | null>(null)
  let failed = $state(false)

  $effect(() => {
    const style = editor.doc.style?.id
    const id = img.id
    if (!style) return
    let alive = true
    list = null
    failed = false
    untrack(() => {
      const doc = editor.doc
      const slot = imageSlot(editor.page, id, doc, doc.stylePictures?.styles) ?? {
        width: img.width,
        height: img.height,
      }
      void (async () => {
        try {
          const browse = await editor.stylePicker?.browse(locale.current).catch(() => undefined)
          const found = await pictures.candidates(slot, style, {
            seed: doc.stylePictures?.seed ?? doc.id,
            exclude: picturesShown(doc),
            n: COUNT,
            ...(browse ? { similar: (s: string) => browse.similar(s, SIMILAR_STYLES) } : {}),
          })
          if (alive) list = found
        } catch {
          if (alive) failed = true
        }
      })()
    })
    return () => {
      alive = false
    }
  })
</script>

<p class="mt-3 mb-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-400">
  {t('For this style')}
</p>
{#if failed}
  <p class="text-xs text-ink-500">{t('Pictures for this style could not be loaded.')}</p>
{:else if !list}
  <p class="text-xs text-ink-400">{t('Searching…')}</p>
{:else}
  <div class="grid grid-cols-3 gap-1.5" data-style-pictures>
    {#each list as choice (choice.name)}
      <button
        type="button"
        class="overflow-hidden rounded-md border border-ink-100 hover:ring-2 hover:ring-brand-400 focus-visible:ring-2 focus-visible:ring-brand-500"
        data-style-picture={choice.name}
        onclick={() => onPick(choice)}
      >
        <img
          src={pictures.url(choice.name, { thumb: choice.thumb })}
          alt=""
          loading="lazy"
          class="block aspect-[3/2] w-full object-cover"
        />
      </button>
    {/each}
  </div>
{/if}
