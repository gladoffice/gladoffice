<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { foldLayout, onSide } from '../../fold/fold'
  import { foldPose, foldTransform } from '../../fold/pose'
  import { t } from '../../i18n'
  import { editor } from '../../store/editorStore.svelte'
  import type { Page } from '../../types'
  import { pageHeight } from '../../utils/pages'
  import { errorToast } from '../overlays.svelte'
  import Modal from '../ui/Modal.svelte'
  import { ui } from '../uiState.svelte'

  /** A folded page's sheet closing in space (docs/spec/leaflets.md, Folded preview). */
  const open = $derived(ui.dialog === 'fold-preview')
  const close = () => (ui.dialog = null)
  /** partly closed, so that the sheet shows how it folds */
  let closed = $state(0.3)
  $effect.pre(() => {
    if (open) closed = 0.3
  })

  const page = $derived(editor.page)
  const fold = $derived(open ? page.fold : undefined)
  const size = $derived.by(() => {
    const [width, height] = [editor.doc.width, pageHeight(editor.doc, page)]
    const k = Math.min(600 / width, 340 / height)
    return { width: width * k, height: height * k, k }
  })
  const panels = $derived.by(() => {
    if (!fold) return []
    const layout = foldLayout(editor.doc, { ...page, fold: onSide(fold, true) })
    return layout!.panels.map((p) => ({
      x: p.x * size.k,
      y: p.y * size.k,
      width: p.width * size.k,
      height: p.height * size.k,
    }))
  })
  const poses = $derived(fold ? foldPose(fold, panels, size, closed, 0.6) : [])
  const across = $derived(fold?.direction !== 'horizontal')

  /** the pictures of the sheet's two sides; a side without a page is blank paper */
  let pictures = $state.raw<{ inside?: string; outside?: string }>({})
  $effect(() => {
    if (!fold) return
    const { pages } = editor.doc
    const at = pages.findIndex((p) => p.id === page.id)
    const isInside = fold.side === 'inside'
    const next = pages[isInside ? at - 1 : at + 1]
    const other = next?.fold && (next.fold.side === 'inside') !== isInside ? next : undefined
    const [inside, outside] = isInside ? [page, other] : [other, page]
    let live = true
    const { doc } = editor
    const scale = Math.min(2, 2 * size.k)
    const make = async () => {
      const { rasterizePageToDataUrl } = await import('../../export/rasterize')
      const picture = (of: Page | undefined) =>
        of &&
        rasterizePageToDataUrl(of, doc.width, pageHeight(doc, of), {
          scale,
          number: pages.findIndex((p) => p.id === of.id) + 1,
        })
      const made = { inside: await picture(inside), outside: await picture(outside) }
      if (live) pictures = made
    }
    make().catch((error: unknown) => {
      if (live) errorToast(t('The folded preview could not be made.'), error)
    })
    return () => {
      live = false
      pictures = {}
    }
  })
</script>

{#snippet face(picture: string | undefined, x: number, y: number, back: boolean)}
  <div
    class="face"
    data-fold-face={back ? 'outside' : 'inside'}
    style:transform={back ? `rotate${across ? 'Y' : 'X'}(180deg)` : undefined}
    style:background-image={picture ? `url("${picture}")` : undefined}
    style:background-size="{size.width}px {size.height}px"
    style:background-position="{-x}px {-y}px"
  ></div>
{/snippet}

<Modal {open} onClose={close} title={t('Folded preview')} width={720}>
  <div class="fold-preview" data-fold-preview>
    <div class="stage" aria-hidden="true">
      <div class="sheet" style:width="{size.width}px" style:height="{size.height}px">
        {#each panels as p, i (i)}
          <div
            class="panel"
            style:left="{p.x}px"
            style:top="{p.y}px"
            style:width="{p.width}px"
            style:height="{p.height}px"
            style:transform-origin="{-p.x}px {-p.y}px"
            style:transform={foldTransform(poses[i]!)}
          >
            {@render face(pictures.inside, p.x, p.y, false)}
            {@render face(
              pictures.outside,
              across ? size.width - p.x - p.width : p.x,
              across ? p.y : size.height - p.y - p.height,
              true,
            )}
          </div>
        {/each}
      </div>
    </div>
    <div class="slider">
      <span>{t('Flat|leaflet')}</span>
      <input
        type="range"
        class="artboard-range"
        min="0"
        max="1"
        step="0.01"
        aria-label={t('Folded preview')}
        data-command="dialog.fold-preview.closed"
        bind:value={closed}
      />
      <span>{t('Closed|leaflet')}</span>
    </div>
  </div>
</Modal>

<style>
  .fold-preview {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .stage {
    display: grid;
    height: 440px;
    overflow: hidden;
    border-radius: 0.5rem;
    background: var(--color-ink-100);
    perspective: 1600px;
    place-items: center;
  }

  .sheet {
    position: relative;
    transform: rotateX(16deg);
    transform-style: preserve-3d;
  }

  .panel {
    position: absolute;
    transform-style: preserve-3d;
  }

  .face {
    position: absolute;
    inset: 0;
    background-color: var(--ab-page-paper);
    background-repeat: no-repeat;
    outline: 1px solid var(--color-ink-200);
    outline-offset: -1px;
    backface-visibility: hidden;
  }

  .slider {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    font-size: 13px;
  }

  .slider input {
    flex: 1;
    cursor: pointer;
  }
</style>
