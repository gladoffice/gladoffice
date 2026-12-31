<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import type { CanvasElement, ImageElement, ShapeElement, TextElement } from '../../types'
  import { codeAppearance, unknownAppearance } from '../../media/unknown-appearance'
  import { codeRunsHere } from '../../code/context'
  import CodeBody from '../../code/CodeBody.svelte'
  import { takesHits } from './hits'
  import ElementNode from './ElementNode.svelte'
  import ImageBody from './ImageBody.svelte'
  import LineBody from './LineBody.svelte'
  import ShapeBody from './ShapeBody.svelte'
  import TableBody from './TableBody.svelte'
  import ChartBody from './ChartBody.svelte'
  import MediaBody from './MediaBody.svelte'
  import EmbedBody from './EmbedBody.svelte'
  import Model3dBody from '../../model3d/Model3dBody.svelte'
  import LightFieldBody from '../../lightfield/LightFieldBody.svelte'
  import FormBody from './FormBody.svelte'
  import TextBody from './TextBody.svelte'
  import MotionParts from './MotionParts.svelte'
  import { effectParams, glowColor, groundFillOf, hasParts } from '../../animation/parts'
  import { getContext, setContext } from 'svelte'
  import { pageNumber } from './pageNumber'
  import { withPageNumber } from '../../text/field'
  import { promptsShown } from './prompts'
  import { promptOf } from '../../layouts/layouts'
  import { t } from '../../i18n'
  import { clipOutset, clipShapeCss } from '../../animation/clip-shape'
  import { calcLive } from '../../calc/live.svelte'
  import { isResult } from '../../calc/model'
  import { mediaIsStill } from '../../media/playing.svelte'

  /** `siblings`: the list `el` is drawn in (a hover fill follows the button it lies on) */
  let { el: source, siblings }: { el: CanvasElement; siblings?: readonly CanvasElement[] } =
    $props()
  const number = pageNumber()
  const prompts = promptsShown()
  // a code element runs only where someone watches: elsewhere it is its poster (code-layer.md, 5)
  const codeRuns = codeRunsHere()
  const el = $derived(
    source.type === 'unknown'
      ? unknownAppearance(source, t('Needs a newer GladOffice'), !!prompts)
      : source.type === 'code' && !codeRuns
        ? codeAppearance(source, t('Code'))
        : source,
  )
  // in the show a result counts over the typed values (docs/spec/editors/presentation.md,
  // Interactive slides); everywhere else it shows its stored text
  const live = mediaIsStill() ? undefined : calcLive()
  /** a text as it shows: a page number field filled, a result counted in the show */
  const shownText = (t: TextElement): TextElement =>
    live && isResult(t) ? { ...t, text: live.text(t) } : t.field ? withPageNumber(t, number?.()) : t

  // PowerPoint's glow and soft edges on shapes and pictures (docs/spec/editors.md, effects);
  // a line's glow (a light ray) too
  const fx = $derived(el.type === 'shape' || el.type === 'image' ? el : null)
  const halo = $derived(
    el.type === 'shape' || el.type === 'image' || el.type === 'line' ? el.glow : undefined,
  )
  const glow = $derived(
    halo
      ? `drop-shadow(0 0 ${halo.size / 2}px ${halo.color}) drop-shadow(0 0 ${halo.size / 2}px ${halo.color})`
      : undefined,
  )
  const feather = (n: number, dir: string) =>
    `linear-gradient(${dir}, transparent, #000 ${n}px, #000 calc(100% - ${n}px), transparent)`
  const soft = $derived(
    fx?.softEdge
      ? `${feather(fx.softEdge, 'to right')}, ${feather(fx.softEdge, 'to bottom')}`
      : undefined,
  )
  // what it draws past its box, as its margin: clip shapes are measured in the margin box,
  // so a clip at the box's edges keeps the stroke, glow and shadow (motion/masks-blend.md 10.2)
  const outset = $derived(clipOutset(el))

  /**
   * A hover fill lies under the text (docs/spec/motion.md, 9.32): a text with one is its own
   * stacking context, its box colour drawn by this box and the fill between the two; a
   * group's fill lies under every text inside it (they are lifted over it).
   */
  const LIFT = 'artboard-hover-fill-lift'
  const lifted = getContext<(() => boolean) | undefined>(LIFT)
  const hoverFill = $derived(!!effectParams(el, 'hover-fill'))
  setContext(LIFT, () => (el.type === 'group' && hoverFill) || !!lifted?.())
  const filledText = $derived(el.type === 'text' && hoverFill)
  const lift = $derived(el.type === 'text' && !!lifted?.())
  /** an empty placeholder saying `text` in the look of its first run */
  const prompted = (box: TextElement, text: string): TextElement => {
    const p = box.paragraphs?.[0]
    return { ...box, text, paragraphs: p && [{ ...p, runs: [{ ...p.runs[0], text }] }] }
  }
  /** a text drawn without its box colour (the box above draws it) */
  const bare = <T extends CanvasElement>(t: T): T =>
    filledText && t.type === 'text' && t.backgroundColor ? { ...t, backgroundColor: undefined } : t
</script>

<!-- a shape or picture with its reflection and soft edges -->
{#snippet effects(fx: ShapeElement | ImageElement)}
  {#if fx.reflection}
    {@const reflection = fx.reflection}
    <!-- the reflection: the element mirrored below itself, fading out -->
    <div
      aria-hidden="true"
      data-reflection
      style:position="absolute"
      style:left="0"
      style:top="{fx.height + reflection.distance}px"
      style:width="100%"
      style:height="100%"
      style:pointer-events="none"
      style:transform="scaleY(-1)"
      style:mask-image="linear-gradient(to top, rgba(0,0,0,{1 - reflection.transparency}),
      transparent {reflection.size * 100}%)"
    >
      {#if fx.type === 'image'}<ImageBody el={fx} />{:else}<ShapeBody el={fx} />{/if}
    </div>
  {/if}
  <!-- without -webkit-mask-composite: Chromium writes its value into the `mask` shorthand of the
    pictures for PNG and PDF, where it is invalid and drops the mask -->
  <div
    style:width="100%"
    style:height="100%"
    style:mask-image={soft}
    style:mask-composite={soft ? 'intersect' : undefined}
  >
    {#if fx.type === 'image'}<ImageBody el={fx} />{:else}<ShapeBody el={fx} />{/if}
  </div>
{/snippet}

{#if !el.hidden}
  <div
    data-el-id={el.id}
    data-el-type={el.type}
    style:pointer-events={takesHits(el) ? undefined : 'none'}
    data-locked={el.locked || undefined}
    data-link-page={el.link && 'page' in el.link ? el.link.page : undefined}
    data-link-url={el.link && 'url' in el.link ? el.link.url : undefined}
    data-link-show={el.link && 'show' in el.link ? el.link.show : undefined}
    data-link-element={el.link && 'page' in el.link ? el.link.element : undefined}
    data-zoom={el.type === 'image' ? el.zoom?.kind : undefined}
    data-zoom-section={el.type === 'image' ? el.zoom?.section : undefined}
    data-zoom-return={el.type === 'image' && el.zoom?.return ? '' : undefined}
    data-outset={outset || undefined}
    style:position="absolute"
    style:left="{el.x - outset}px"
    style:top="{el.y - outset}px"
    style:margin={outset ? `${outset}px` : undefined}
    style:width="{el.width}px"
    style:height="{el.height}px"
    style:transform={el.rotation ? `rotate(${el.rotation}deg)` : undefined}
    style:opacity={el.opacity}
    style:color={glowColor(el)}
    style:isolation={filledText ? 'isolate' : undefined}
    style:background-color={filledText && el.type === 'text' ? el.backgroundColor : undefined}
    style:z-index={lift ? '1' : undefined}
    style:clip-path={el.clipShape ? clipShapeCss(el.clipShape, outset > 0) : undefined}
    style:mix-blend-mode={el.blend}
  >
    {#if glow && fx}
      <!-- the glow on a box of its own: the player's filter on the element adds to it -->
      <div data-glow style:position="absolute" style:inset="0" style:filter={glow}>
        {@render effects(fx)}
      </div>
    {:else if fx}
      {@render effects(fx)}
    {/if}
    {#if el.type === 'text' && el.placeholder && !el.text && prompts?.(el.id)}
      <!-- an empty placeholder's prompt, on the canvas only -->
      <div style:opacity="0.45" style:width="100%" style:height="100%" data-prompt>
        <TextBody el={prompted(el, t(promptOf(el.placeholder)))} />
      </div>
    {:else if el.type === 'text'}
      <TextBody el={bare(shownText(el))} />
    {:else if el.type === 'image' || el.type === 'shape'}
      <!-- drawn above, with its effects -->
    {:else if el.type === 'line' && glow}
      <!-- the glow on a box of its own, as a shape's -->
      <div data-glow style:position="absolute" style:inset="0" style:filter={glow}>
        <LineBody {el} />
      </div>
    {:else if el.type === 'line'}
      <LineBody {el} />
    {:else if el.type === 'table'}
      <TableBody {el} />
    {:else if el.type === 'chart'}
      <ChartBody {el} />
    {:else if el.type === 'media'}
      <MediaBody {el} />
    {:else if el.type === 'embed'}
      <EmbedBody {el} />
    {:else if el.type === 'model3d'}
      <Model3dBody {el} />
    {:else if el.type === 'lightfield'}
      <LightFieldBody {el} />
    {:else if el.type === 'code'}
      <CodeBody {el} />
    {:else if el.type === 'form'}
      <FormBody {el} />
    {:else}
      <!-- a scaleContent group at another width: its design, scaled (docs/spec/auto-layout.md) -->
      <div
        style:position="relative"
        style:pointer-events={source.type === 'unknown' ? 'none' : undefined}
        style:width={el.drawScale ? `${el.width / el.drawScale}px` : '100%'}
        style:height={el.drawScale ? `${el.height / el.drawScale}px` : '100%'}
        style:transform={el.drawScale ? `scale(${el.drawScale})` : undefined}
        style:transform-origin={el.drawScale ? '0 0' : undefined}
      >
        {#each el.children as child (child.id)}
          <ElementNode el={child} siblings={el.children} />
        {/each}
      </div>
    {/if}
    {#if hasParts(el) || (siblings && groundFillOf(el, siblings))}<MotionParts
        {el}
        {siblings}
      />{/if}
  </div>
{/if}
