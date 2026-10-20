<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import type { ImageElement } from '../../types'
  import type { PictureChoice, PictureLibrary, TemplateLibrary } from '../config'
  import { imageSlot, picturesShown } from '../../utils/pictureSlots'

  /**
   * Replace picture › Suggested (docs/spec/editors.md, Library pictures): the best library
   * pictures for the image as a slot, ranked by the slot's subject and the styles of the
   * template the document was made from, loaded when shown.
   */
  let {
    img,
    pictures,
    templates,
    onPick,
  }: {
    img: ImageElement
    pictures: PictureLibrary
    /** the catalogue, for the source template's `styles` */
    templates?: Pick<TemplateLibrary, 'index' | 'loadCategory'>
    onPick: (choice: PictureChoice) => void
  } = $props()

  /** how many pictures the list offers */
  const COUNT = 12

  let list = $state.raw<PictureChoice[] | null>(null)
  let failed = $state(false)

  /** the source template's `styles` from its catalogue metadata; none when unknown */
  async function templateStyles(id: string | undefined): Promise<string[]> {
    const category = id && templates?.index.find((s) => s.id === id)?.category
    if (!category) return []
    const metas = await templates!.loadCategory(category).catch(() => [])
    return metas.find((m) => m.id === id)?.styles ?? []
  }

  $effect(() => {
    const id = img.id
    let alive = true
    list = null
    failed = false
    untrack(() => {
      const doc = editor.doc
      void (async () => {
        try {
          const styles = await templateStyles(doc.template)
          const slot = imageSlot(editor.page, id, doc, styles) ?? {
            width: img.width,
            height: img.height,
          }
          const found = await pictures.candidates(slot, styles[0] ?? '', {
            seed: doc.template ?? doc.id,
            exclude: picturesShown(doc),
            n: COUNT,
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
  {t('Suggested')}
</p>
{#if failed}
  <p class="text-xs text-ink-500">{t('Suggested pictures could not be loaded.')}</p>
{:else if !list}
  <p class="text-xs text-ink-400">{t('Searching…')}</p>
{:else}
  <div class="grid grid-cols-3 gap-1.5" data-suggested-pictures>
    {#each list as choice (choice.name)}
      <button
        type="button"
        class="overflow-hidden rounded-md border border-ink-100 hover:ring-2 hover:ring-brand-400 focus-visible:ring-2 focus-visible:ring-brand-500"
        data-suggested-picture={choice.name}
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
