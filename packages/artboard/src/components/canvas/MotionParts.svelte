<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * What an element's effects add to it (docs/spec/motion.md, 9.7, Parts), drawn in its
   * final state: tape strips stay; the route's follower, the sheen band, the hover fill and
   * the turntable's glint (9.14) wait outside the element or hidden. The player moves each as `data-motion-part`; the
   * hand-drawn boil's filters are defined here for it.
   */
  import type { CanvasElement } from '../../types'
  import { fnv1a } from '../../animation/random'
  import { isPlainColor } from '../../text/runs'
  import { cropGeometry } from '../../utils/crop'
  import { pathPoints } from '../../animation/effects/path'
  import { CARVE_FRAMES, carveFrame, carveParams } from '../../animation/effects/carve'
  import { pixelBlocks } from '../../animation/effects/pixel-resolve'
  import TextBody from './TextBody.svelte'
  import {
    boilId,
    carveId,
    effectParams,
    fillGround,
    groundFillOf,
    hoverFillColour,
    hoverFillOutline,
    sheenRunCss,
    strokeRoute,
    tapeStrips,
    tornEnds,
    withAlpha,
  } from '../../animation/parts'

  let { el, siblings = [] }: { el: CanvasElement; siblings?: readonly CanvasElement[] } = $props()

  const tape = $derived(effectParams(el, 'tape'))
  const strips = $derived(tape ? tapeStrips(el) : [])
  const route = $derived(effectParams(el, 'route-draw'))
  /** where the follower starts: the route's first point */
  const start = $derived.by(() => {
    const d = route && route.follower !== 'none' ? strokeRoute(el) : undefined
    return d ? pathPoints(d, 1)[0]! : null
  })
  const ink = $derived(
    el.type === 'line' ? el.stroke : el.type === 'shape' && el.stroke ? el.stroke : '#000',
  )
  const dot = $derived(
    Math.max(5, 1.6 * (el.type === 'line' || el.type === 'shape' ? el.strokeWidth || 0 : 0)),
  )
  // a tilting card's sheen is a soft, wide band (docs/spec/motion.md, 9.11)
  const tilt = $derived(effectParams(el, 'hover-tilt'))
  /** a text's own sheen lights its glyphs through a copy of the text (9.18) */
  const glyphSheen = $derived(el.type === 'text' ? sheenRunCss(el) : null)
  const sheen = $derived(
    (glyphSheen ? null : effectParams(el, 'sheen')) ??
      (tilt?.sheen ? { angle: 25, band: 0.5 } : null),
  )
  /** a text on a button has its hover fill drawn by the button (9.33) */
  const fill = $derived(fillGround(el, siblings) ? null : effectParams(el, 'hover-fill'))
  /** the text whose hover fill this button draws */
  const carried = $derived(groundFillOf(el, siblings))
  const carriedFill = $derived(carried ? effectParams(carried, 'hover-fill') : null)
  /** the rounded shape the fill follows: the element's own (9.33) */
  const outline = $derived(fill || carriedFill ? hoverFillOutline(el) : null)
  const turntable = $derived(effectParams(el, 'turntable-3d'))
  const glint = $derived(turntable && turntable.glint !== false && turntable.glint !== 'false')
  /** the glint's band: a soft white diagonal that sweeps across the turning card */
  const GLINT =
    'linear-gradient(105deg, transparent 32%, rgba(255,255,255,0.42) 50%, transparent 68%)'
  /**
   * light on a picture lands only where the picture is: its alpha, placed as the picture is
   * drawn, masks the sheen and the glint (a cut-out's empty corners stay dark). A flipped
   * picture keeps the box (a mask cannot be flipped).
   */
  const lit = $derived.by(() => {
    if (el.type !== 'image' || !el.src || el.flipH || el.flipV) return null
    const c = cropGeometry(el)
    const r = (n: number) => Math.round(n * 100) / 100
    return {
      image: `url("${el.src.replace(/["\\\n]/g, (ch) => encodeURIComponent(ch))}")`,
      size: `${r(c.imgW)}px ${r(c.imgH)}px`,
      position: `${r(c.left)}px ${r(c.top)}px`,
    }
  })
  const boil = $derived(effectParams(el, 'line-boil'))
  // the compare's handle (9.13): a divider with a round grip, hidden at rest
  const slider = $derived(effectParams(el, 'slider-reveal'))
  const grip = $derived(Math.max(18, Math.min(44, Math.min(el.width, el.height) * 0.08)))
  const frames = $derived(boil ? Math.max(2, Math.min(6, Math.round(Number(boil.frames)) || 3)) : 0)
  /** a colour from the document goes into CSS: a plain one only, never one that could load */
  const solid = (v: unknown) => (isPlainColor(v) ? v : '#000')
  // batch 3: the carve's lighting, one filter a frame (docs/spec/motion.md, 9.12)
  const carve = $derived.by(() => {
    const p = effectParams(el, 'carve')
    if (!p) return []
    const { angle, depth } = carveParams(p)
    return Array.from({ length: CARVE_FRAMES }, (_, k) => carveFrame(k, CARVE_FRAMES, angle, depth))
  })
  // the signature effects: pixel resolve's filters, one a step (docs/spec/motion.md, 9.17);
  // they take the carve's ids, so an element with both keeps the carve's
  const pixel = $derived.by(() => {
    const p = effectParams(el, 'pixel-resolve')
    return p && !carve.length ? pixelBlocks(p) : []
  })
</script>

{#if carve.length}
  <svg aria-hidden="true" width="0" height="0" style:position="absolute">
    <defs>
      {#each carve as f, k (k)}
        <!-- the height is the element's luminance; flat parts light at one half (no change) -->
        <filter id={carveId(el.id, k)} color-interpolation-filters="sRGB">
          <feColorMatrix in="SourceGraphic" type="luminanceToAlpha" result="h" />
          <feDiffuseLighting
            in="h"
            surfaceScale={f.depth}
            diffuseConstant={f.kd}
            lighting-color="#fff"
            result="l"
          >
            <feDistantLight azimuth="225" elevation={f.elevation} />
          </feDiffuseLighting>
          <feComposite in="l" in2="SourceAlpha" operator="in" result="lit" />
          <feComposite in="SourceGraphic" in2="lit" operator="arithmetic" k2="1" k3="1" k4="-0.5" />
        </filter>
      {/each}
    </defs>
  </svg>
{/if}

{#if pixel.length}
  <svg aria-hidden="true" width="0" height="0" style:position="absolute">
    <defs>
      {#each pixel as b, k (k)}
        <!-- a dot of colour at each block's centre, grown to fill the block -->
        <filter id={carveId(el.id, k)} x="0" y="0" width="1" height="1">
          <feFlood x={b / 2 - 1} y={b / 2 - 1} width="2" height="2" />
          <feComposite width={b} height={b} />
          <feTile result="a" />
          <feComposite in="SourceGraphic" in2="a" operator="in" />
          <feMorphology operator="dilate" radius={b / 2} />
        </filter>
      {/each}
    </defs>
  </svg>
{/if}

{#if frames}
  <svg aria-hidden="true" width="0" height="0" style:position="absolute">
    <defs>
      {#each Array.from({ length: frames }, (_, i) => i) as i (i)}
        <filter
          id={boilId(el.id, i)}
          filterUnits="userSpaceOnUse"
          x="-12"
          y="-12"
          width={el.width + 24}
          height={el.height + 24}
        >
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.035"
            numOctaves="2"
            seed={(fnv1a(el.id) % 997) + i}
          />
          <feDisplacementMap
            in="SourceGraphic"
            scale={Number(boil?.amount) * 2}
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      {/each}
    </defs>
  </svg>
{/if}
{#each strips as s, i (i)}
  <div
    aria-hidden="true"
    data-motion-part="tape"
    style:position="absolute"
    style:left="{s.x - s.length / 2}px"
    style:top="{s.y - s.thickness / 2}px"
    style:width="{s.length}px"
    style:height="{s.thickness}px"
    style:transform="rotate({s.turn}deg)"
    style:background={withAlpha(solid(tape?.color), 0.6)}
    style:clip-path={tornEnds(fnv1a(`${el.id}:${i}`))}
    style:pointer-events="none"
  ></div>
{/each}
{#if start}
  <div
    aria-hidden="true"
    data-motion-part="follower"
    style:position="absolute"
    style:left="{start.x - dot}px"
    style:top="{start.y - (route?.follower === 'pin' ? 2.6 * dot : dot)}px"
    style:width="{2 * dot}px"
    style:height="{route?.follower === 'pin' ? 2.6 * dot : 2 * dot}px"
    style:opacity="0"
    style:pointer-events="none"
  >
    {#if route?.follower === 'pin'}
      <svg viewBox="0 0 20 26" width="100%" height="100%" style:display="block">
        <path d="M10 26C10 26 0 15 0 9.5A10 10 0 0 1 20 9.5C20 15 10 26 10 26Z" fill={ink} />
        <circle cx="10" cy="9.5" r="3.6" fill="#fff" />
      </svg>
    {:else}
      <div
        style:width="100%"
        style:height="100%"
        style:border-radius="50%"
        style:background={ink}
      ></div>
    {/if}
  </div>
{/if}
{#if glyphSheen && el.type === 'text'}
  <!-- the sheen on the glyphs: the text again, transparent, its runs carrying the band -->
  <div
    aria-hidden="true"
    data-sheen-copy
    inert
    style:position="absolute"
    style:inset="0"
    style:pointer-events="none"
  >
    <TextBody {el} sheen={glyphSheen} />
  </div>
{/if}
{#if sheen}
  <div
    aria-hidden="true"
    style:position="absolute"
    style:inset="0"
    style:overflow="hidden"
    style:pointer-events="none"
    style:mask-image={lit?.image}
    style:mask-size={lit?.size}
    style:mask-position={lit?.position}
    style:mask-repeat={lit ? 'no-repeat' : undefined}
  >
    <div
      data-motion-part="sheen"
      style:position="absolute"
      style:inset="0"
      style:translate="100% 0"
      style:background="linear-gradient({90 + Number(sheen.angle)}deg, transparent {50 -
        Number(sheen.band) * 50}%, rgba(255,255,255,0.55) 50%, transparent {50 +
        Number(sheen.band) * 50}%)"
    ></div>
  </div>
{/if}
{#if slider}
  <div
    aria-hidden="true"
    data-motion-part="handle"
    style:position="absolute"
    style:left="0"
    style:top="0"
    style:width="0"
    style:height="100%"
    style:opacity="0"
    style:pointer-events="none"
  >
    <div
      style:position="absolute"
      style:left="-1.5px"
      style:top="0"
      style:width="3px"
      style:height="100%"
      style:background={solid(slider.color)}
      style:box-shadow="0 0 12px rgba(0,0,0,0.6)"
    ></div>
    <div
      style:position="absolute"
      style:left="{-grip / 2}px"
      style:top="calc(50% - {grip / 2}px)"
      style:width="{grip}px"
      style:height="{grip}px"
      style:border-radius="50%"
      style:background={solid(slider.color)}
      style:box-shadow="0 0 12px rgba(0,0,0,0.6)"
    ></div>
  </div>
{/if}
{#if glint}
  <div
    aria-hidden="true"
    style:position="absolute"
    style:inset="0"
    style:overflow="hidden"
    style:pointer-events="none"
    style:mask-image={lit?.image}
    style:mask-size={lit?.size}
    style:mask-position={lit?.position}
    style:mask-repeat={lit ? 'no-repeat' : undefined}
  >
    <div
      data-motion-part="glint"
      style:position="absolute"
      style:inset="0"
      style:opacity="0"
      style:background={GLINT}
    ></div>
  </div>
{/if}
{#if fill}
  <!-- under the text (docs/spec/motion.md, 9.32): a text's fill lies under its glyphs, in
       the element's own stacking context (ElementNode); it follows the element's rounded
       shape (9.33) and slides in by its clip (hooks.ts) -->
  <div
    aria-hidden="true"
    data-motion-part="hover-fill"
    style:position="absolute"
    style:inset="0"
    style:z-index={el.type === 'text' ? '-1' : undefined}
    style:background={hoverFillColour(solid(fill.color), fill.opacity)}
    style:border-radius={outline?.radius}
    style:mask-image={outline?.mask}
    style:mask-size={outline?.mask ? '100% 100%' : undefined}
    style:-webkit-mask-image={outline?.mask}
    style:-webkit-mask-size={outline?.mask ? '100% 100%' : undefined}
    style:clip-path="inset(0 100% 0 0)"
    style:pointer-events="none"
  ></div>
{/if}
{#if carried && carriedFill}
  <!-- the hover fill of the text this button holds (9.33): over the button, under the text
       drawn after it, in the button's own shape; the text's hover plays it (player.ts) -->
  <div
    aria-hidden="true"
    data-motion-part="hover-fill"
    data-for={carried.id}
    style:position="absolute"
    style:inset="0"
    style:background={hoverFillColour(solid(carriedFill.color), carriedFill.opacity)}
    style:border-radius={outline?.radius}
    style:mask-image={outline?.mask}
    style:mask-size={outline?.mask ? '100% 100%' : undefined}
    style:-webkit-mask-image={outline?.mask}
    style:-webkit-mask-size={outline?.mask ? '100% 100%' : undefined}
    style:clip-path="inset(0 100% 0 0)"
    style:pointer-events="none"
  ></div>
{/if}
