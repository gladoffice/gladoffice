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

<div class="grid grid-cols-2 gap-2 p-2" data-layout-grid>
  {#each layouts as layout (layout.id)}
    <button
      type="button"
      data-layout={layout.id}
      aria-pressed={current === layout.id}
      title={nameOf(layout)}
      onclick={() => onPick(layout)}
      class="flex flex-col gap-1 rounded-lg border p-1.5 text-left transition-colors {current ===
      layout.id
        ? 'border-brand-500 bg-brand-50'
        : 'border-ink-200 hover:border-brand-300'}"
    >
      <svg viewBox="0 0 {width} {height}" class="w-full rounded bg-surface ring-1 ring-ink-100">
        {#each layout.placeholders as ph, i (i)}
          <rect
            x={ph.x}
            y={ph.y}
            width={ph.width}
            height={ph.height}
            rx={Math.min(width, height) * 0.01}
            class="fill-ink-100 stroke-ink-300"
            stroke-width={width / 300}
          />
        {/each}
      </svg>
      <span class="truncate text-[11px] text-ink-600">{nameOf(layout)}</span>
    </button>
  {/each}
</div>
