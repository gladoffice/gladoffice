<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { CodeElement } from '../types'
  import { t } from '../i18n'
  import { codeAppearance } from '../media/unknown-appearance'
  import { embedPlace } from '../embed/preview.svelte'
  import ElementNode from '../components/canvas/ElementNode.svelte'

  /**
   * A code element where it may run (docs/spec/code-layer.md, 6): its poster, or the stand-in
   * box, under the frame its code draws in once that has drawn. Everything that runs code
   * loads on use (`CodeLive.svelte`, the `code-layer` chunk).
   */
  let { el }: { el: CodeElement } = $props()

  let state = $state('loading')
  // the editing canvas draws the stand-in in the app's colours, the show in the document's
  const editing = embedPlace() === 'canvas'
  // the poster alone at the box's origin, with ids of its own so it is never taken for the
  // element (selection, the player's effects)
  const look = $derived(
    codeAppearance(
      {
        id: `${el.id}/poster`,
        type: 'code',
        src: '',
        runtime: '',
        x: 0,
        y: 0,
        width: el.width,
        height: el.height,
        rotation: 0,
        opacity: 1,
        poster: el.poster,
      },
      t('Code'),
      editing,
    ),
  )
</script>

<div
  class="artboard-code"
  data-code
  data-code-state={state}
  style:position="relative"
  style:width="100%"
  style:height="100%"
>
  {#if state !== 'running'}
    <div style:position="absolute" style:inset="0" style:pointer-events="none">
      <ElementNode el={look} />
    </div>
  {/if}
  {#await import('./CodeLive.svelte') then live}
    <live.default {el} onstate={(next: string) => (state = next)} />
  {/await}
</div>
