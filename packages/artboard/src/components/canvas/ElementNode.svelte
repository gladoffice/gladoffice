<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import type { CanvasElement } from '../../types'
  import ElementNode from './ElementNode.svelte'
  import ImageBody from './ImageBody.svelte'
  import LineBody from './LineBody.svelte'
  import ShapeBody from './ShapeBody.svelte'
  import TableBody from './TableBody.svelte'
  import ChartBody from './ChartBody.svelte'
  import MediaBody from './MediaBody.svelte'
  import TextBody from './TextBody.svelte'
  import { pageNumber, withPageNumber } from './pageNumber'
  import { promptsShown } from './prompts'
  import { PROMPTS } from '../../layouts/layouts'
  import { t } from '../../i18n'

  let { el }: { el: CanvasElement } = $props()
  const number = pageNumber()
  const prompts = promptsShown()
</script>

{#if !el.hidden}
  <div
    data-el-id={el.id}
    data-el-type={el.type}
    data-locked={el.locked || undefined}
    data-link-page={el.link && 'page' in el.link ? el.link.page : undefined}
    data-link-url={el.link && 'url' in el.link ? el.link.url : undefined}
    style:position="absolute"
    style:left="{el.x}px"
    style:top="{el.y}px"
    style:width="{el.width}px"
    style:height="{el.height}px"
    style:transform={el.rotation ? `rotate(${el.rotation}deg)` : undefined}
    style:opacity={el.opacity}
  >
    {#if el.type === 'text' && el.placeholder && !el.text && prompts?.(el.id)}
      <!-- an empty placeholder's prompt, on the canvas only -->
      <div style:opacity="0.45" style:width="100%" style:height="100%" data-prompt>
        <TextBody el={{ ...el, text: t(PROMPTS[el.placeholder]) }} />
      </div>
    {:else if el.type === 'text'}
      <TextBody el={el.field ? withPageNumber(el, number?.()) : el} />
    {:else if el.type === 'image'}
      <ImageBody {el} />
    {:else if el.type === 'shape'}
      <ShapeBody {el} />
    {:else if el.type === 'line'}
      <LineBody {el} />
    {:else if el.type === 'table'}
      <TableBody {el} />
    {:else if el.type === 'chart'}
      <ChartBody {el} />
    {:else if el.type === 'media'}
      <MediaBody {el} />
    {:else}
      <div style:position="relative" style:width="100%" style:height="100%">
        {#each el.children as child (child.id)}
          <ElementNode el={child} />
        {/each}
      </div>
    {/if}
  </div>
{/if}
