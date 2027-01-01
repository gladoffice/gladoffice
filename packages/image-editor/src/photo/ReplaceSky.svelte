<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Filter › Replace Sky… (docs/spec/image-editor.md, Smooth Skin and Replace Sky): the skies we
     draw as tiles, or a picture of the user's own; the choice shows on the canvas until OK. -->
<script lang="ts">
  import '../late/words'
  import { untrack } from 'svelte'
  import type { Attachment } from 'svelte/attachments'
  import Buttons from '../adjust/Buttons.svelte'
  import type { DialogProps } from '../tools/context'
  import type { SkyChoice, SkySession } from './replace-sky-command.svelte'
  import { drawSky, SKY_IDS, skyName, type SkyId } from './skies'

  let { ctx, close, session }: DialogProps & { session: SkySession } = $props()

  let sky = $state.raw<SkyChoice>('clouds')
  let error = $state('')
  let input: HTMLInputElement
  $effect(() => {
    const chosen = sky
    untrack(() => session.choose(chosen))
  })
  $effect(() => {
    void ctx.version
    void session.preview
    untrack(() => session.show())
  })

  export function ok() {
    session.ok()
  }
  export function cancel() {
    session.cancel()
  }

  async function opened() {
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    error = ''
    try {
      const { decode } = await import('../codec')
      const { pixels } = await decode(file)
      sky = { name: file.name.replace(/\.[^.]+$/, ''), pixels }
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    }
  }

  const tile =
    (id: SkyId): Attachment<HTMLCanvasElement> =>
    (canvas) => {
      const { data } = drawSky(id, canvas.width, canvas.height)
      const image = new ImageData(
        data as Uint8ClampedArray<ArrayBuffer>,
        canvas.width,
        canvas.height,
      )
      canvas.getContext('2d')?.putImageData(image, 0, 0)
    }
</script>

<Buttons
  {ctx}
  {session}
  title="replaceSky"
  reset={() => (sky = 'clouds')}
  ok={() => (ok(), close())}
  cancel={() => (cancel(), close())}
>
  <div class="pe-skies" role="group" aria-label={ctx.t('replaceSky')}>
    {#each SKY_IDS as id (id)}
      <button
        type="button"
        class="pe-sky"
        aria-pressed={sky === id}
        onclick={() => (sky = id)}
        data-pe-sky={id}
      >
        <canvas width="144" height="96" {@attach tile(id)}></canvas>
        {ctx.t(skyName(id))}
      </button>
    {/each}
  </div>
  <input type="file" accept="image/*" hidden bind:this={input} onchange={opened} data-pe-sky-file />
  <button
    type="button"
    class="pe-text-button"
    aria-pressed={typeof sky === 'object'}
    onclick={() => input.click()}
    data-pe-sky-open>{ctx.t('openImage')}</button
  >
  {#if typeof sky === 'object'}<span class="pe-sky-name">{sky.name}</span>{/if}
  {#if error}<p class="pe-sky-name" role="alert">{error}</p>{/if}
</Buttons>

<style>
  .pe-skies {
    display: grid;
    grid-template-columns: repeat(2, auto);
    justify-content: start;
    gap: 4px;
  }
  .pe-sky {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    padding: 4px;
    font-size: 12px;
    cursor: pointer;
    background: none;
    border: 2px solid transparent;
    border-radius: var(--radius-sm);
  }
  .pe-sky:hover {
    background: var(--bg-hover);
  }
  .pe-sky[aria-pressed='true'] {
    border-color: var(--accent);
    background: var(--bg-selected);
  }
  /* document content: the same in both themes */
  .pe-sky canvas {
    display: block;
    width: 108px;
    height: 72px;
    border-radius: var(--radius-sm);
  }
  .pe-sky-name {
    margin: 0;
    overflow-wrap: anywhere;
    color: var(--text-muted);
  }
</style>
