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
  }: {
    onPick: (shapeId: string) => void
    draggable?: boolean
    current?: string
    ids?: readonly string[]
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
      <div class="px-3 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
        {t(group.label)}
      </div>
    {/if}
    <div class="grid {ids ? 'grid-cols-5' : 'grid-cols-4'} gap-1 px-3">
      {#each group.shapes as def (def.id)}
        <button
          type="button"
          title={t(def.name)}
          aria-label={t(def.name)}
          aria-pressed={current === def.id}
          data-shape={def.id}
          {draggable}
          ondragstart={draggable ? dragPayload({ kind: 'shape', shapeId: def.id }) : undefined}
          onclick={() => onPick(def.id)}
          class="group aspect-square rounded-lg p-1.5 transition-colors hover:bg-brand-50 {current ===
          def.id
            ? 'bg-brand-50'
            : ''}"
        >
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="xMidYMid meet"
            class="h-full w-full text-ink-400 transition-colors group-hover:text-brand-600"
          >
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
