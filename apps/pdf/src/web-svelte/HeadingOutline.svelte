<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { i18next } from '@/app/i18n';
  import type { HeadingNode } from '@/app/navigation/heading-outline';
  let {
    lang,
    nodes,
    onNavigate,
  }: { lang: string; nodes: HeadingNode[]; onNavigate(page: number, fraction: number): void } =
    $props();
  const t = $derived(i18next.getFixedT(lang));
  let collapsed = $state<Set<string>>(new Set());
  const titleId = $props.id();
</script>

{#snippet tree(items: HeadingNode[], prefix: string)}
  <ul class="m-0 list-none ps-3">
    {#each items as node, index (`${node.pageIndex}:${node.fraction}:${node.title}`)}
      {@const key = `${prefix}.${index}`}
      <li>
        <div class="flex items-center gap-1">
          {#if node.children.length}
            <button
              type="button"
              aria-label={t('view.subheadings')}
              aria-expanded={!collapsed.has(key)}
              class="w-4 shrink-0 rtl:-scale-x-100"
              onclick={() => {
                const next = new Set(collapsed);
                if (next.has(key)) next.delete(key);
                else next.add(key);
                collapsed = next;
              }}>{collapsed.has(key) ? '▸' : '▾'}</button
            >
          {:else}
            <span class="w-4 shrink-0" aria-hidden="true"></span>
          {/if}
          <button
            type="button"
            class="min-w-0 flex-1 truncate rounded py-1 text-start text-[12px] hover:bg-slate-200"
            data-testid={`heading-${key}`}
            onclick={() => onNavigate(node.pageIndex, node.fraction)}>{node.title}</button
          >
          <span class="shrink-0 text-[10px] text-slate-500">{node.pageIndex + 1}</span>
        </div>
        {#if node.children.length && !collapsed.has(key)}{@render tree(node.children, key)}{/if}
      </li>
    {/each}
  </ul>
{/snippet}
<section aria-labelledby={titleId} data-testid="heading-outline">
  <p id={titleId} class="px-2 py-1 text-[12px] text-slate-500">{t('view.headingOutline')}</p>
  {@render tree(nodes, '')}
</section>
