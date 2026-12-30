<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. Modified by GladOffice. -->
<script lang="ts">
  import { t } from '../i18n'
  import type { UseNames } from '../types'
  import type { GalleryFilters } from './galleryUrl'

  /** The template gallery's chosen tag, models, style, looks, motions and uses, each removable */
  let {
    filters,
    set,
    authors,
    style,
    styleName,
    looks,
    lookNames,
    motions,
    uses,
    names,
  }: {
    filters: GalleryFilters
    set: (patch: Partial<GalleryFilters>) => void
    authors: string[]
    style: string | undefined
    /** the chosen style's name, when known */
    styleName: { id: string; name?: string } | undefined
    looks: string[]
    /** the names of the looks and the motions */
    lookNames: Record<string, string> | null
    motions: string[]
    uses: string[]
    names: UseNames | null
  } = $props()
</script>

<!-- the chosen tag, models, style, looks, motions and uses, each removable -->
<div class="filter-chips" data-filter-chips>
  {#snippet chip(label: string, clear: () => void, kind: string)}
    <span class="chip" data-filter-chip={kind}>
      <span class="chip-label">{label}</span>
      <button
        type="button"
        onclick={clear}
        aria-label={t('Remove {name}', { name: label })}
        class="chip-remove">✕</button
      >
    </span>
  {/snippet}
  {#if filters.tag}
    {@render chip(filters.tag, () => set({ tag: undefined }), 'tag')}
  {/if}
  {#each authors as author (author)}
    {@render chip(author, () => set({ authors: authors.filter((x) => x !== author) }), 'model')}
  {/each}
  {#if style}
    {@render chip(
      (styleName?.id === style && styleName.name) || style,
      () => set({ style: undefined }),
      'style',
    )}
  {/if}
  {#each looks as id (id)}
    {@render chip(
      lookNames?.[id] ?? id,
      () => set({ looks: looks.filter((x) => x !== id) }),
      'look',
    )}
  {/each}
  {#each motions as id (id)}
    {@render chip(
      lookNames?.[id] ?? id,
      () => set({ motions: motions.filter((x) => x !== id) }),
      'motion',
    )}
  {/each}
  {#each uses as id (id)}
    {@render chip(
      names?.groups[id] ?? names?.uses[id]?.[0] ?? id,
      () => set({ uses: uses.filter((x) => x !== id) }),
      'use',
    )}
  {/each}
</div>

<style>
  .filter-chips {
    margin-top: 0.5rem;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.375rem;
  }

  .chip {
    display: flex;
    max-width: 100%;
    align-items: center;
    gap: 0.25rem;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-brand-50);
    padding-block: 0.25rem;
    padding-right: 0.25rem;
    padding-left: 0.75rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-brand-700);
  }

  .chip-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .chip-remove {
    display: flex;
    height: 1.25rem;
    width: 1.25rem;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border-radius: calc(infinity * 1px);
  }

  @media (hover: hover) {
    .chip-remove:hover {
      background-color: var(--color-brand-100);
    }
  }
</style>
