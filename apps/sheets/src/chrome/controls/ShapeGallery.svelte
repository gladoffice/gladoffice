<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: Svelte port of the ribbon's ShapeGallerySelect (ExcelShell.tsx). -->
<!-- Insert > Shapes: the cross-app outline-icon gallery, minus Lines (the grid
     draws shapes as filled paths and cannot show stroke-only connectors). The
     trigger is an invisible cover over its row. -->
<script lang="ts">
  import { dismissPopover } from '@gladoffice/ui/popover-dismiss'
  import {
    SHAPE_GALLERY_GROUPS,
    shapePreviewBox,
    shapePreviewPath,
  } from '@gladoffice/ui/shape-library'
  import { getChrome } from '../context'
  import type { ChromeKey } from '../i18n'

  let { label, onPick }: { label: string; onPick: (prst: string) => void } = $props()

  const chrome = getChrome()
  const groups = SHAPE_GALLERY_GROUPS.filter((group) => group.groupKey !== 'ribbonShapeGroupLines')
  const SIZE = 18
  let open = $state(false)
  let wrap: HTMLDivElement | undefined = $state()

  $effect(() => {
    if (!open) return
    return dismissPopover(
      () => (open = false),
      () => [wrap],
    )
  })
</script>

<div bind:this={wrap} class="menu-select menu-select-cover">
  <button
    type="button"
    class="cover-select"
    aria-label={label}
    aria-haspopup="listbox"
    aria-expanded={open}
    onclick={() => (open = !open)}
  ></button>
  {#if open}
    <div class="menu-select-drop rb-shape-gallery" role="listbox" aria-label={label}>
      {#each groups as group (group.groupKey)}
        <div>
          <div class="rb-drop-title">{chrome.t(group.groupKey as ChromeKey)}</div>
          <div class="rb-shape-grid">
            {#each group.shapes as shape (shape.prst)}
              {@const box = shapePreviewBox(shape.prst, SIZE)}
              {@const path = shapePreviewPath(shape.prst, box.w, box.h)}
              <button
                type="button"
                class="rb-shape-cell"
                data-tip={chrome.t(shape.labelKey as ChromeKey)}
                aria-label={chrome.t(shape.labelKey as ChromeKey)}
                onclick={() => {
                  open = false
                  onPick(shape.prst)
                }}
              >
                <svg
                  width={SIZE}
                  height={SIZE}
                  viewBox="-1 {-1 - (SIZE - box.h) / 2} {SIZE + 2} {SIZE + 2}"
                  aria-hidden="true"
                >
                  {#if path}
                    <path
                      d={path}
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.2"
                      stroke-linejoin="round"
                    />
                  {/if}
                </svg>
              </button>
            {/each}
          </div>
        </div>
      {/each}
    </div>
  {/if}
</div>
