<script lang="ts">
  import { locale, t, type TemplateMeta } from '@artboard/editor'
  import { categoryLabel } from '@artboard/templates'
  import TemplateCard from './TemplateCard.svelte'

  let {
    title,
    category,
    total,
    items,
    columns,
    categoryLinks = false,
  }: {
    title: string
    category?: string
    total?: number
    items: TemplateMeta[]
    columns: string
    categoryLinks?: boolean
  } = $props()

  const headingId = $derived(`shelf-${(category ?? title).replace(/\W+/g, '-').toLowerCase()}`)
</script>

{#if items.length}
  <section aria-labelledby={headingId} class="mx-auto max-w-6xl px-4 pt-12">
    <div class="mb-3 flex items-baseline justify-between gap-4">
      <h2 id={headingId} class="text-xl font-bold text-ink-950">{title}</h2>
      {#if category}
        <a
          href="#/templates/{category}"
          class="shrink-0 text-sm font-semibold text-brand-600 hover:text-brand-700"
        >
          {t('See all')} {total} →
        </a>
      {/if}
    </div>
    <div class="grid items-start gap-4 {columns}">
      {#each items as meta (meta.id)}
        <div>
          <TemplateCard {meta} />
          {#if categoryLinks}
            <a
              href="#/templates/{meta.category}"
              class="mt-1 inline-block px-0.5 text-xs font-semibold text-brand-600 hover:underline"
            >
              {categoryLabel(meta.category, locale.current)} →
            </a>
          {/if}
        </div>
      {/each}
    </div>
  </section>
{/if}
