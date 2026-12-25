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

  // an edit of the picture is a new object with the same id
  const id = $derived(img.id)
  $effect(() => {
    void id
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

<p class="heading">
  {t('Suggested')}
</p>
{#if failed}
  <p class="failed">{t('Suggested images could not be loaded.')}</p>
{:else if !list}
  <p class="searching">{t('Searching…')}</p>
{:else}
  <div class="pictures" data-suggested-pictures>
    {#each list as choice, i (choice.name)}
      <button
        type="button"
        aria-label="{t('Suggested')} {i + 1}"
        class="picture"
        data-suggested-picture={choice.name}
        onclick={() => onPick(choice)}
      >
        <img
          src={pictures.url(choice.name, { thumb: choice.thumb })}
          alt=""
          loading="lazy"
          class="thumb"
        />
      </button>
    {/each}
  </div>
{/if}

<style>
  .heading {
    margin-top: 0.75rem;
    margin-bottom: 0.375rem;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.05em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }

  .failed {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-500);
  }

  .searching {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-400);
  }

  .pictures {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.375rem;
  }

  .picture {
    overflow: hidden;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-100);
  }

  .picture:focus-visible {
    box-shadow: 0 0 0 2px var(--color-brand-500);
  }

  @media (hover: hover) {
    .picture:hover {
      box-shadow: 0 0 0 2px var(--color-brand-400);
    }

    .picture:hover:focus-visible {
      box-shadow: 0 0 0 2px var(--color-brand-500);
    }
  }

  .thumb {
    display: block;
    aspect-ratio: 3/2;
    width: 100%;
    object-fit: cover;
  }
</style>
