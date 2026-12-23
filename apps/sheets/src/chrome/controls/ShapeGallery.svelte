<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Insert > Shapes: the cross-app outline-icon gallery, minus Lines (the grid
     draws shapes as filled paths and cannot show stroke-only connectors). The
     trigger is an invisible cover over its row. -->
<script lang="ts">
  import { closeOnEscape, dismissPopover } from '@gladoffice/ui/popover-dismiss'
  import { lazyPart } from '@gladoffice/ui/svelte/lazy-part'
  import { getChrome } from '../context'
  import { isSheetsKey } from '../i18n'

  let {
    label,
    onPick,
    command,
  }: {
    label: string
    onPick: (prst: string) => void
    /** the trigger's command id (`data-command`) */
    command?: string | undefined
  } = $props()

  const chrome = getChrome()
  /** The library's keys are plain strings; one the dictionaries lack shows as itself. */
  const name = (key: string): string => (isSheetsKey(key) ? chrome.t(key) : key)
  // the shape library (and its preset geometry) loads when the gallery first opens, not at
  // Sheets' opening (editors/spreadsheet.md, First open)
  const library = lazyPart(() =>
    import('@gladoffice/ui/shape-library').then((module) => ({ default: module })),
  )
  const SIZE = 18
  let open = $state(false)
  let wrap: HTMLDivElement | undefined = $state()
  const shapes = $derived(open ? library.need() : undefined)
  const groups = $derived(
    shapes?.SHAPE_GALLERY_GROUPS.filter((group) => group.groupKey !== 'ribbonShapeGroupLines') ??
      [],
  )

  $effect(() => {
    if (!open) return
    return dismissPopover(
      () => (open = false),
      () => [wrap],
    )
  })
  $effect(() => {
    if (!open || !wrap) return
    return closeOnEscape(wrap, () => {
      open = false
      wrap?.querySelector('button')?.focus()
    })
  })
</script>

<div bind:this={wrap} class="menu-select menu-select-cover">
  <button
    type="button"
    class="cover-select"
    data-command={command}
    aria-label={label}
    aria-haspopup="listbox"
    aria-expanded={open}
    onclick={() => (open = !open)}
  ></button>
  {#if open && shapes}
    <div class="menu-select-drop rb-shape-gallery" role="listbox" aria-label={label}>
      {#each groups as group (group.groupKey)}
        <div>
          <div class="rb-drop-title">{name(group.groupKey)}</div>
          <div class="rb-shape-grid">
            {#each group.shapes as shape (shape.prst)}
              {@const box = shapes.shapePreviewBox(shape.prst, SIZE)}
              {@const path = shapes.shapePreviewPath(shape.prst, box.w, box.h)}
              <button
                type="button"
                class="rb-shape-cell"
                data-tip={name(shape.labelKey)}
                aria-label={name(shape.labelKey)}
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
