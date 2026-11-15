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
  <ul class="tree">
    {#each items as node, index (`${node.pageIndex}:${node.fraction}:${node.title}`)}
      {@const key = `${prefix}.${index}`}
      <li>
        <div class="node">
          {#if node.children.length}
            <button
              type="button"
              aria-label={t('view.subheadings')}
              aria-expanded={!collapsed.has(key)}
              class="twisty"
              onclick={() => {
                const next = new Set(collapsed);
                if (next.has(key)) next.delete(key);
                else next.add(key);
                collapsed = next;
              }}>{collapsed.has(key) ? '▸' : '▾'}</button
            >
          {:else}
            <span class="twisty-space" aria-hidden="true"></span>
          {/if}
          <button
            type="button"
            class="heading-link"
            data-testid={`heading-${key}`}
            onclick={() => onNavigate(node.pageIndex, node.fraction)}>{node.title}</button
          >
          <span class="page-number">{node.pageIndex + 1}</span>
        </div>
        {#if node.children.length && !collapsed.has(key)}{@render tree(node.children, key)}{/if}
      </li>
    {/each}
  </ul>
{/snippet}
<section aria-labelledby={titleId} data-testid="heading-outline">
  <p id={titleId} class="outline-title">{t('view.headingOutline')}</p>
  {@render tree(nodes, '')}
</section>

<style>
  .tree {
    margin: 0;
    list-style-type: none;
    padding-inline-start: 0.75rem;
  }

  .node {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  .twisty {
    width: 1rem;
    flex-shrink: 0;
  }

  .twisty:where(:global(:dir(rtl)), :global([dir='rtl']), :global([dir='rtl'] *)) {
    scale: -100% 1;
  }

  .twisty-space {
    width: 1rem;
    flex-shrink: 0;
  }

  .heading-link {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    border-radius: 0.25rem;
    padding-block: 0.25rem;
    text-align: start;
    font-size: 12px;
  }

  @media (hover: hover) {
    .heading-link:hover {
      background-color: var(--border);
    }
  }

  .page-number {
    flex-shrink: 0;
    font-size: 10px;
    color: var(--text-muted);
  }

  .outline-title {
    padding-inline: 0.5rem;
    padding-block: 0.25rem;
    font-size: 12px;
    color: var(--text-muted);
  }
</style>
