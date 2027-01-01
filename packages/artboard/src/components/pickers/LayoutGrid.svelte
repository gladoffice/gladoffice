<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { SlideLayout } from '../../types'
  import { shownName } from '../../i18n'

  /**
   * The deck's layouts as small wireframes (docs/spec/editors.md, Layouts and
   * placeholders): New slide and Change layout pick from it.
   */
  let {
    layouts,
    width,
    height,
    current,
    builtIn = false,
    onPick,
  }: {
    layouts: SlideLayout[]
    width: number
    height: number
    current?: string
    builtIn?: boolean
    onPick: (layout: SlideLayout) => void
  } = $props()

  // built-in names are translated; a deck's own layouts keep their names
  const nameOf = (l: SlideLayout) => shownName(l.name, builtIn)
</script>

<div class="layout-grid" data-layout-grid>
  {#each layouts as layout (layout.id)}
    <button
      type="button"
      data-layout={layout.id}
      aria-pressed={current === layout.id}
      title={nameOf(layout)}
      onclick={() => onPick(layout)}
      class="layout"
      class:on={current === layout.id}
    >
      <svg viewBox="0 0 {width} {height}" class="thumb">
        {#each layout.placeholders as ph, i (i)}
          <rect
            x={ph.x}
            y={ph.y}
            width={ph.width}
            height={ph.height}
            rx={Math.min(width, height) * 0.01}
            class="slot"
            stroke-width={width / 300}
          />
        {/each}
      </svg>
      <span class="name">{nameOf(layout)}</span>
    </button>
  {/each}
</div>

<style>
  .layout-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
    padding: 0.5rem;
  }

  .layout {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    padding: 0.375rem;
    text-align: start;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
    border-color: var(--color-ink-200);
  }

  @media (hover: hover) {
    .layout:not(.on):hover {
      border-color: var(--color-brand-300);
    }
  }

  .layout.on {
    border-color: var(--color-brand-500);
    background-color: var(--color-brand-50);
  }

  .thumb {
    width: 100%;
    border-radius: 0.25rem;
    background-color: var(--color-surface);
    box-shadow: 0 0 0 1px var(--color-ink-100);
  }

  .slot {
    fill: var(--color-ink-100);
    stroke: var(--color-ink-300);
  }

  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    color: var(--color-ink-600);
  }
</style>
