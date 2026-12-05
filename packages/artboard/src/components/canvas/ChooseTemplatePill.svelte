<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { isEmptyDeck } from '../../utils/empty-page'
  import { getEditorConfig } from '../config'
  import { openTemplateLibrary } from '../panels/tabs'
  import { choosePlace, contentBottom } from './choose-template-place'

  /**
   * An empty deck's "Or Choose a template" (docs/spec/editors/presentation.md, Choose a
   * template): editor chrome over the canvas, never part of the slide, in the free band under
   * the slide's lowest element, else in the grey area below the slide, else not at all.
   * `width` and `height` are the slide as drawn.
   */
  let { width, height }: { width: number; height: number } = $props()

  /** the pill's height and the room it keeps from anything (screen px) */
  const HEIGHT = 32
  const MARGIN = 12

  const offered = !!getEditorConfig().templates
  const place = $derived.by(() => {
    if (!offered || editor.masterView || !isEmptyDeck(editor.doc)) return null
    const { zoom, pan, viewportSize } = editor
    return choosePlace({
      slideTop: pan.y,
      slideBottom: pan.y + height * zoom,
      content: pan.y + contentBottom(editor.page.elements, { page: editor.page, height }) * zoom,
      viewTop: 0,
      viewBottom: viewportSize.height,
      height: HEIGHT,
      margin: MARGIN,
    })
  })
  // "Or {button}": the languages put the button where their grammar wants it
  const parts = $derived(t('Or {button}').split('{button}'))
</script>

{#if place}
  <div
    class="choose-template"
    data-choose-template={place.on}
    style:top="{place.top}px"
    style:left="{editor.pan.x + (width * editor.zoom) / 2}px"
    style:height="{HEIGHT}px"
    role="presentation"
    onpointerdown={(e) => e.stopPropagation()}
    ondblclick={(e) => e.stopPropagation()}
  >
    {parts[0]}<button
      type="button"
      class="choose"
      data-command="canvas.Choose a template"
      onclick={openTemplateLibrary}>{t('Choose a template')}</button
    >{parts[1] ?? ''}
  </div>
{/if}

<style>
  .choose-template {
    position: absolute;
    z-index: 2;
    display: flex;
    transform: translateX(-50%);
    align-items: center;
    gap: 0.375rem;
    white-space: nowrap;
    border-radius: 9999px;
    border: 1px solid var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.75rem 0.25rem;
    font-size: 0.8125rem;
    color: var(--color-ink-500);
    box-shadow: 0 1px 3px var(--ab-black-25);
  }

  .choose {
    cursor: pointer;
    border-radius: 9999px;
    background-color: var(--color-brand-600);
    padding: 0.25rem 0.75rem;
    font-weight: 600;
    color: var(--color-on-brand);
  }

  @media (hover: hover) {
    .choose:hover {
      background-color: var(--color-brand-700);
    }
  }
</style>
