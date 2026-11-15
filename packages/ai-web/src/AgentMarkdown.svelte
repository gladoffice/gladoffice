<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- An answer's Markdown, split out of AgentPanel.svelte: the panel's stylesheet styles it. -->
<script lang="ts">
  import type { AgentPanelProps } from './agent-panel'
  import { agentMarkdown, type AgentInline, type AgentList } from './agent-panel-markdown'

  let { text, onNavigate }: { text: string; onNavigate: AgentPanelProps['onNavigate'] } = $props()
</script>

{#snippet inline(
  nodes: AgentInline[],
)}{#each nodes as node, part (part)}{#if node.kind === 'text'}{node.text}{:else if node.kind === 'code'}<code
        >{node.text}</code
      >{:else if node.kind === 'strong'}<strong>{@render inline(node.children)}</strong
      >{:else if node.kind === 'em'}<em>{@render inline(node.children)}</em
      >{:else if node.kind === 'link'}{#if onNavigate}<button
          type="button"
          class="citation"
          onclick={() => onNavigate(node.href)}><bdi>{node.label}</bdi></button
        >{:else}<bdi>{node.label}</bdi>{/if}{/if}{/each}{/snippet}

{#snippet list(block: AgentList)}
  {#if block.ordered}
    <ol start={block.start}>
      {#each block.items as item, row (row)}<li>
          <span class="md-item">{@render inline(item.content)}</span>{#if item.list}{@render list(
              item.list,
            )}{/if}
        </li>{/each}
    </ol>
  {:else}
    <ul>
      {#each block.items as item, row (row)}<li>
          <span class="md-item">{@render inline(item.content)}</span>{#if item.list}{@render list(
              item.list,
            )}{/if}
        </li>{/each}
    </ul>
  {/if}
{/snippet}

{#each agentMarkdown(text) as block, part (part)}
  {#if block.kind === 'heading'}
    <p class="md-heading md-h{block.level}">{@render inline(block.children)}</p>
  {:else if block.kind === 'paragraph'}
    <p>{@render inline(block.children)}</p>
  {:else if block.kind === 'code'}
    <pre dir="ltr"><code>{block.text}</code></pre>
  {:else if block.kind === 'list'}
    {@render list(block)}
  {:else}
    <div class="md-table">
      <table>
        <thead>
          <tr>
            {#each block.header as cell, column (column)}<th>{@render inline(cell)}</th>{/each}
          </tr>
        </thead>
        <tbody>
          {#each block.rows as cells, row (row)}
            <tr>
              {#each cells as cell, column (column)}<td>{@render inline(cell)}</td>{/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
{/each}
