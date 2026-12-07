<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts" module>
  import { shapeGallery } from '../../shapes/shape-path'

  // the thumbnails are made once, when the gallery has arrived
  const groups = shapeGallery()
</script>

<script lang="ts">
  import { artboardStringsIn } from '@gladoffice/artboard/strings-in'
  import { getEditor } from '../../store/editor.svelte'

  /**
   * The Basic shapes flyout's groups and thumbnails (docs/spec/svg-editor.md, Basic shapes),
   * in the gallery's own chunk: it loads with the flyout's first open (lazy-parts.ts). The
   * names are the Design editor's translations.
   */
  let { onPick }: { onPick: (shapeId: string) => void } = $props()

  const editor = getEditor()

  let name = $state.raw((english: string) => english)
  $effect(() => {
    let current = true
    artboardStringsIn(editor.lang).then(
      (lookup) => {
        if (current) name = lookup
      },
      // offline: English rather than the previous language's names
      () => {
        if (current) name = (english) => english
      },
    )
    return () => {
      current = false
    }
  })
</script>

{#each groups as group (group.id)}
  <div class="shapes-flyout-group">{name(group.label)}</div>
  <div class="shapes-flyout-grid">
    {#each group.shapes as shape (shape.id)}
      <button
        type="button"
        class="shapes-flyout-shape"
        data-shape={shape.id}
        title={name(shape.name)}
        aria-label={name(shape.name)}
        aria-pressed={editor.tool.active === 'shape' && editor.tool.shapeId === shape.id}
        onclick={() => onPick(shape.id)}
      >
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <path
            transform="translate(0 {shape.y})"
            d={shape.d}
            fill={shape.line ? 'none' : 'currentColor'}
            fill-rule={shape.fillRule}
            stroke={shape.line ? 'currentColor' : 'none'}
            stroke-width="5"
          />
        </svg>
      </button>
    {/each}
  </div>
{/each}

<style>
  .shapes-flyout-group {
    padding: var(--space-2) var(--space-3) var(--space-1);
    color: var(--text-secondary);
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.025em;
    text-transform: uppercase;
  }

  .shapes-flyout-grid {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 2px;
    padding-inline: var(--space-2);
  }

  .shapes-flyout-shape {
    aspect-ratio: 1 / 1;
    padding: 5px;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-secondary);
    cursor: pointer;
  }

  .shapes-flyout-shape svg {
    display: block;
    width: 100%;
    height: 100%;
  }

  .shapes-flyout-shape[aria-pressed='true'] {
    background: var(--svg-accent-soft);
    color: var(--svg-accent);
  }

  @media (hover: hover) {
    .shapes-flyout-shape:hover {
      background: var(--svg-accent-soft);
      color: var(--svg-accent);
    }
  }
</style>
