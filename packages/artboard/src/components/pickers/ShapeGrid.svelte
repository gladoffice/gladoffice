<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { SHAPES, SHAPE_GROUPS, SHADES, shapeById, shapeGeometry } from '../../data/shapes'
  import { t } from '../../i18n'
  import { dragPayload } from '../panels/dragData'

  /** The shape gallery by group: Insert › Shapes and Change Shape pick from it; Crop to
   * shape picks from a list of its own (`ids`, one grid without group headers). */
  let {
    onPick,
    draggable = false,
    current,
    ids,
    commands = false,
  }: {
    onPick: (shapeId: string) => void
    draggable?: boolean
    current?: string
    ids?: readonly string[]
    /** each shape is a command of the Elements panel (docs/spec/command-search.md) */
    commands?: boolean
  } = $props()

  const groups = $derived(
    ids
      ? [{ id: 'list', label: '', shapes: ids.map((id) => shapeById(id)) }]
      : SHAPE_GROUPS.map((g) => ({
          ...g,
          shapes: SHAPES.filter((s) => s.group === g.id && !s.hidden),
        })),
  )
  /** a PowerPoint preset's preview: its square outline, shades and own lines */
  const preview = (id: string) => shapeGeometry({ shapeId: id, width: 100, height: 100 })
</script>

{#each groups as group (group.id)}
  {#if group.shapes.length}
    {#if group.label}
      <div class="group-label">
        {t(group.label)}
      </div>
    {/if}
    <div class="shapes" class:ids>
      {#each group.shapes as def (def.id)}
        <button
          type="button"
          title={t(def.name)}
          aria-label={t(def.name)}
          aria-pressed={current === def.id}
          data-shape={def.id}
          data-command={commands ? `panel.elements.shape.${def.id}` : undefined}
          {draggable}
          ondragstart={draggable ? dragPayload({ kind: 'shape', shapeId: def.id }) : undefined}
          onclick={() => onPick(def.id)}
          class="shape"
          class:on={current === def.id}
        >
          <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" class="preview">
            {#if def.preset}
              {@const g = preview(def.id)}
              {#if !def.outline}
                <path d={g.d} fill="currentColor" />
                {#each g.shades ?? [] as part, i (i)}
                  <path
                    d={part.d}
                    fill={SHADES[part.shade].color}
                    fill-opacity={SHADES[part.shade].opacity}
                  />
                {/each}
              {/if}
              {#if g.line !== undefined}
                <path
                  d={g.line}
                  fill="none"
                  stroke="currentColor"
                  stroke-width="5"
                  stroke-linejoin="round"
                />
              {/if}
            {:else if def.pathFor}
              <!-- aspect-aware shapes preview in a wide box, where their curves differ -->
              <svg y="22" width="100" height="56" viewBox="0 0 100 100" preserveAspectRatio="none">
                <path d={def.pathFor(100, 56)} fill="currentColor" fill-rule={def.fillRule} />
              </svg>
            {:else}
              <path d={def.path} fill="currentColor" fill-rule={def.fillRule} />
            {/if}
          </svg>
        </button>
      {/each}
    </div>
  {/if}
{/each}

<style>
  .group-label {
    padding-inline: 0.75rem;
    padding-top: 0.75rem;
    padding-bottom: 0.25rem;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.025em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }

  .shapes {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.25rem;
    padding-inline: 0.75rem;
  }

  .shapes.ids {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }

  .shape {
    aspect-ratio: 1 / 1;
    border-radius: 0.5rem;
    padding: 0.375rem;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .shape.on {
    background-color: var(--color-brand-50);
  }

  .preview {
    height: 100%;
    width: 100%;
    color: var(--color-ink-400);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .shape:hover {
      background-color: var(--color-brand-50);
    }

    .shape:hover .preview {
      color: var(--color-brand-600);
    }
  }
</style>
