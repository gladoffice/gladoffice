<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Filter › Replace Sky… (docs/spec/image-editor.md, Smooth Skin and Replace Sky): the skies we
     draw as tiles, or a picture of the user's own; the choice shows on the canvas until OK. -->
<script lang="ts">
  import '../late/words'
  import { untrack } from 'svelte'
  import type { Attachment } from 'svelte/attachments'
  import Buttons from '../adjust/Buttons.svelte'
  import type { AdjustSession } from '../adjust/registry'
  import type { FilterDef } from '../filters/def'
  import { SKY_IDS, type SkyId } from '../filters/replace-sky'
  import { filtered } from '../filters/run'
  import { blank, type Pixels } from '../pixels'
  import type { DialogProps } from '../tools/context'

  let { ctx, close, def, session }: DialogProps & { def: FilterDef; session: AdjustSession } =
    $props()

  const skyName = (id: SkyId) =>
    `sky${id[0]!.toUpperCase()}${id.slice(1)}` as `sky${Capitalize<SkyId>}`

  let sky = $state.raw<SkyId | { name: string; pixels: Pixels }>('clouds')
  let error = $state('')
  let input: HTMLInputElement
  /** the filter's values for the choice, a picture of the user's own in its data */
  function values() {
    if (typeof sky === 'string') return { sky }
    def.data!.picture = sky.pixels
    return { sky: 'picture' }
  }
  $effect(() => {
    void ctx.version
    void session.preview
    session.show(values())
  })

  /** the picture file being read, the newest choice; false once it turns out unreadable */
  let reading: Promise<boolean> | null = null
  let closed = false
  export async function ok() {
    while (reading) if (!(await reading)) return
    if (closed) return
    closed = true
    session.ok(values())
    close()
  }
  export function cancel() {
    closed = true
    session.cancel()
  }

  function choose(chosen: typeof sky) {
    reading = null
    error = ''
    sky = chosen
  }
  function opened() {
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    error = ''
    const own = import('../codec')
      .then(({ decode }) => decode(file))
      .then(
        ({ pixels }) => {
          if (reading === own) choose({ name: file.name.replace(/\.[^.]+$/, ''), pixels })
          return true
        },
        (e: unknown) => {
          if (reading !== own) return true
          reading = null
          error = e instanceof Error ? e.message : String(e)
          return false
        },
      )
    reading = own
  }

  const W = 144
  const H = 96
  const tiles = untrack(() => filtered(def, { tiles: true }, blank(W, H * SKY_IDS.length)))
  const tile =
    (n: number): Attachment<HTMLCanvasElement> =>
    (canvas) =>
      void tiles.then(({ data }) => {
        const own = data.slice(n * H * W * 4, (n + 1) * H * W * 4) as Uint8ClampedArray<ArrayBuffer>
        canvas.getContext('2d')?.putImageData(new ImageData(own, W, H), 0, 0)
      })
</script>

<Buttons
  {ctx}
  {session}
  title="replaceSky"
  reset={() => choose('clouds')}
  {ok}
  cancel={() => (cancel(), close())}
>
  <div class="pe-skies" role="group" aria-label={ctx.t('replaceSky')}>
    {#each SKY_IDS as id, n (id)}
      <button
        type="button"
        class="pe-sky"
        aria-pressed={sky === id}
        onclick={() => choose(id)}
        data-pe-sky={id}
      >
        <canvas width={W} height={H} {@attach tile(n)}></canvas>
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
  /* under .pe-skies, or the editor's rule for every button of a dialog wins and a tile is 28 px high */
  .pe-skies .pe-sky {
    display: flex;
    flex-direction: column;
    gap: 2px;
    height: auto;
    padding: 4px;
    font-size: 12px;
    cursor: pointer;
    background: none;
    border: 2px solid transparent;
    border-radius: var(--radius-sm);
  }
  .pe-skies .pe-sky:hover {
    background: var(--bg-hover);
  }
  .pe-skies .pe-sky[aria-pressed='true'] {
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
