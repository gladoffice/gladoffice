<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. Modified by GladOffice. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import type { ShapeElement } from '../../types'
  import { shapeGeometry, SHADES } from '../../data/shapes'
  import { BEVEL_LIGHT, gradientSvgCoords, gradientSvgStops, isGradient } from '../../utils/fills'
  import { PATTERN_CELL, patternPath } from '../../utils/patterns'
  import { shadowFilter } from './bridge'
  import { isPlainShadow, shadowMatrix } from '../../utils/shadow'
  import {
    compoundBands,
    dashedDraw,
    strokeDash,
    strokeLinecap,
    strokeLinejoin,
  } from '../../utils/outline'
  import { drawnGeometry, drawnSvg } from '../../utils/drawn'
  import { sketchFillSvg } from '../../utils/sketchFill'
  import { scalePath, splitSubpaths } from '../../utils/pathCommands'
  import { effectParams } from '../../animation/parts'
  import { shaderLook } from '../../animation/shader-still'
  import { strokeFadeOf } from '../../utils/stroke-fade'
  import { fadeMaskSvg } from '../../utils/fade-cuts'
  import { pathLength } from '../../animation/effects/path'

  let { el }: { el: ShapeElement } = $props()

  const uid = $props.id()
  const gradientId = `artboard-gradient-${uid}`
  const shadowId = `artboard-shadow-${uid}`
  /** an outer shadow at full size is a CSS drop shadow; inner and perspective ones are layers */
  const special = $derived(el.shadow && !isPlainShadow(el.shadow) ? el.shadow : null)
  /** the outline in the element's px, flipped as the shape is */
  const silhouette = $derived(
    `translate(${el.width / 2} ${el.height / 2}) scale(${el.flipH ? -1 : 1} ${el.flipV ? -1 : 1}) ` +
      `translate(${-el.width / 2} ${-el.height / 2}) scale(${el.width / 100} ${el.height / 100})`,
  )
  const filled = $derived(
    !!el.fillImage ||
      !!el.fillPattern ||
      typeof el.fill !== 'string' ||
      !/^(transparent|none)$/i.test(el.fill),
  )
  /** how far the inner shadow's surround reaches past the box */
  const pad = $derived(
    special ? special.blur * 2 + Math.abs(special.x) + Math.abs(special.y) + 4 : 0,
  )
  const geometry = $derived(shapeGeometry(el))
  /** the outline stroked: a preset's own line (brackets, a cube's edges), else the filled outline */
  const outline = $derived(geometry.line ?? geometry.d)
  /**
   * a shader background at rest (docs/spec/motion.md, 9.14): its designed gradient, and its
   * still frame over it, clipped to the outline
   */
  const shader = $derived(shaderLook(el))
  const gradient = $derived(shader ? shader.fill : isGradient(el.fill) ? el.fill : null)
  /** a picture or texture fill: covering the box (fill), stretched over it, or tiles at their size */
  const picture = $derived(shader ? null : (el.fillImage ?? null))
  /** a pattern fill: PowerPoint's 8 × 8 cell in its two colours */
  const pattern = $derived(picture || shader ? null : (el.fillPattern ?? null))
  /** a hand-drawn fill (utils/sketchFill.ts) in the element's px, in the fill's colour */
  const sketch = $derived(
    picture || pattern || shader || !el.fillSketch ? null : sketchFillSvg(el, geometry),
  )
  const fillPaint = $derived(
    picture
      ? `url(#${gradientId}-picture)`
      : pattern
        ? `url(#${gradientId}-pattern)`
        : sketch !== null
          ? 'none'
          : gradient
            ? `url(#${gradientId})`
            : (el.fill as string),
  )
  const dash = $derived(strokeDash(el))
  /** a drawn outline (utils/drawn.ts) in the element's px, in place of the plain one */
  const drawn = $derived(
    el.strokeKind && el.strokeWidth > 0
      ? drawnSvg(
          drawnGeometry({
            id: el.id,
            kind: el.strokeKind,
            params: el.strokeParams,
            width: el.strokeWidth,
            d: scalePath(outline, el.width / 100, el.height / 100),
            dash: el.strokeStyle,
            compound: el.strokeCompound,
            rotation: el.rotation,
            flipH: el.flipH,
            flipV: el.flipV,
            passes: el.strokePasses,
          }),
          el.stroke ?? '#000',
        )
      : null,
  )
  /** the outline's paint: its gradient, or its colour */
  const lineGradient = $derived(el.strokeWidth > 0 && !drawn ? (el.strokeGradient ?? null) : null)
  const strokePaint = $derived(
    el.strokeWidth > 0 && !drawn
      ? lineGradient
        ? `url(#${gradientId}-line)`
        : (el.stroke ?? '#000')
      : 'none',
  )
  /** a compound line: the stroke cut into bands by a mask */
  const bands = $derived(el.strokeWidth > 0 && !drawn ? compoundBands(el.strokeCompound) : [])
  /** an outline of several pieces that draws on: each piece its own stroke part, drawn one
   * after another (docs/spec/motion.md, 9.7, Stroke length; timeline.ts pieceParts) */
  const DRAWS = ['draw-on', 'route-draw', 'contour-rise'] as const
  const pieces = $derived(
    !drawn && !bands.length && DRAWS.some((id) => effectParams(el, id))
      ? splitSubpaths(outline)
      : [],
  )
  /** a dashed outline draws by its pieces too, in a mask over its dashes, so the draw keeps
   * them (motion/build-foundation.md, Dashed strokes) */
  const masked = $derived(pieces.length > 0 && dashedDraw(el))
  const byPieces = $derived(pieces.length > 1 || masked)
  /** a stroke fading out at its end (utils/stroke-fade.ts): its share, and the stroked
   * outline in px with its length, masked in px as the drawn outline is */
  const fade = $derived(strokePaint !== 'none' && !drawn ? strokeFadeOf(el) : 0)
  const fadeMask = $derived.by(() => {
    if (!fade) return ''
    const d = scalePath(outline, el.width / 100, el.height / 100)
    const box: [number, number, number, number] = [
      -el.width,
      -el.height,
      el.width * 3,
      el.height * 3,
    ]
    return fadeMaskSvg(d, pathLength(d), fade, el.strokeWidth, strokeLinecap(el), box)
  })
</script>

{#if special && !special.inner}
  <!-- a scaled or skewed outer shadow: the blurred silhouette under the shape -->
  <svg
    aria-hidden="true"
    data-shadow="perspective"
    viewBox="0 0 {el.width} {el.height}"
    style:position="absolute"
    style:left="0"
    style:top="0"
    style:width="100%"
    style:height="100%"
    style:overflow="visible"
    style:pointer-events="none"
  >
    <defs>
      <filter id={shadowId} x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation={special.blur / 2} />
      </filter>
    </defs>
    <g filter="url(#{shadowId})" transform={shadowMatrix(special, el.width, el.height)}>
      <path
        d={geometry.d}
        transform={silhouette}
        fill={filled ? special.color : 'none'}
        fill-rule={geometry.fillRule}
        stroke={el.strokeWidth > 0 ? special.color : 'none'}
        stroke-width={el.strokeWidth}
        vector-effect="non-scaling-stroke"
      />
    </g>
  </svg>
{/if}
<svg
  viewBox="0 0 100 100"
  preserveAspectRatio="none"
  style:position="relative"
  style:width="100%"
  style:height="100%"
  style:display="block"
  style:overflow="visible"
  style:filter={special ? undefined : shadowFilter(el.shadow)}
  style:transform="scale({el.flipH ? -1 : 1}, {el.flipV ? -1 : 1})"
>
  {#if picture}
    <defs>
      {#if picture.mode === 'tile' && picture.tile}
        <!-- the 0–100 box is the shape's px stretched: a tile's size in its units -->
        <pattern
          id="{gradientId}-picture"
          patternUnits="userSpaceOnUse"
          width={(picture.tile.width * 100) / Math.max(1, el.width)}
          height={(picture.tile.height * 100) / Math.max(1, el.height)}
        >
          <image
            href={picture.src}
            width={(picture.tile.width * 100) / Math.max(1, el.width)}
            height={(picture.tile.height * 100) / Math.max(1, el.height)}
            preserveAspectRatio="none"
            opacity={1 - (picture.transparency ?? 0)}
          />
        </pattern>
      {:else if picture.mode === 'fill'}
        <!-- cover in the shape's px, then the 0–100 box's stretch -->
        <pattern id="{gradientId}-picture" patternUnits="userSpaceOnUse" width="100" height="100">
          <image
            href={picture.src}
            width={Math.max(1, el.width)}
            height={Math.max(1, el.height)}
            transform="scale({100 / Math.max(1, el.width)} {100 / Math.max(1, el.height)})"
            preserveAspectRatio="xMidYMid slice"
            opacity={1 - (picture.transparency ?? 0)}
          />
        </pattern>
      {:else}
        <pattern id="{gradientId}-picture" patternUnits="userSpaceOnUse" width="100" height="100">
          <image
            href={picture.src}
            width="100"
            height="100"
            preserveAspectRatio="none"
            opacity={1 - (picture.transparency ?? 0)}
          />
        </pattern>
      {/if}
    </defs>
  {/if}
  {#if pattern}
    <defs>
      <!-- the 0–100 box is the shape's px stretched: the cell's size in its units -->
      <pattern
        id="{gradientId}-pattern"
        patternUnits="userSpaceOnUse"
        width={(PATTERN_CELL * 100) / Math.max(1, el.width)}
        height={(PATTERN_CELL * 100) / Math.max(1, el.height)}
        viewBox="0 0 8 8"
        preserveAspectRatio="none"
      >
        <rect width="8" height="8" fill={pattern.bg} />
        <path d={patternPath(pattern.preset)} fill={pattern.fg} shape-rendering="crispEdges" />
      </pattern>
    </defs>
  {/if}
  {#if el.bevel && filled}
    <defs>
      <clipPath id="{gradientId}-bevel-clip">
        <path d={geometry.d} fill-rule={geometry.fillRule} />
      </clipPath>
      <linearGradient id="{gradientId}-bevel" x1="0" y1="0" x2="1" y2="1">
        {#each BEVEL_LIGHT as s, i (i)}
          <stop offset={s.offset} stop-color={s.color} stop-opacity={s.opacity} />
        {/each}
      </linearGradient>
    </defs>
  {/if}
  {#if lineGradient}
    <defs>
      {#if lineGradient.type === 'radial'}
        <radialGradient id="{gradientId}-line">
          {#each gradientSvgStops(lineGradient) as s, i (i)}
            <stop offset={s.offset} stop-color={s.color} />
          {/each}
        </radialGradient>
      {:else}
        <linearGradient id="{gradientId}-line" {...gradientSvgCoords(lineGradient.angle)}>
          {#each gradientSvgStops(lineGradient) as s, i (i)}
            <stop offset={s.offset} stop-color={s.color} />
          {/each}
        </linearGradient>
      {/if}
    </defs>
  {/if}
  {#if bands.length}
    <defs>
      <mask
        id="{gradientId}-bands"
        maskUnits="userSpaceOnUse"
        x="-50"
        y="-50"
        width="200"
        height="200"
      >
        {#each bands as band, i (i)}
          <path
            d={outline}
            fill="none"
            stroke={band.keep ? '#fff' : '#000'}
            stroke-width={el.strokeWidth * band.width}
            stroke-linecap={strokeLinecap(el)}
            stroke-linejoin={strokeLinejoin(el)}
            vector-effect="non-scaling-stroke"
          />
        {/each}
      </mask>
    </defs>
  {/if}
  {#if gradient}
    <defs>
      {#if gradient.type === 'radial'}
        <radialGradient id={gradientId}>
          {#each gradientSvgStops(gradient) as s, i (i)}
            <stop offset={s.offset} stop-color={s.color} />
          {/each}
        </radialGradient>
      {:else}
        <linearGradient id={gradientId} {...gradientSvgCoords(gradient.angle)}>
          {#each gradientSvgStops(gradient) as s, i (i)}
            <stop offset={s.offset} stop-color={s.color} />
          {/each}
        </linearGradient>
      {/if}
    </defs>
  {/if}
  {#if sketch}
    <!-- a hand-drawn fill, under the outline; in px: undo the 0–100 box's stretch -->
    <g
      data-sketch-fill={el.fillSketch?.style}
      transform="scale({100 / Math.max(el.width, 0.01)} {100 / Math.max(el.height, 0.01)})"
    >
      {@html trustedHtml(sketch)}
    </g>
  {/if}
  <!-- data-shape-d: the outline a shape morph animates (animation/effects/shape-morph.ts) -->
  <path
    data-shape-d
    d={geometry.d}
    fill={fillPaint}
    fill-rule={geometry.fillRule}
    stroke={bands.length || geometry.line !== undefined || byPieces || fade ? 'none' : strokePaint}
    stroke-width={el.strokeWidth}
    stroke-dasharray={dash}
    vector-effect="non-scaling-stroke"
    stroke-linecap={strokeLinecap(el)}
    stroke-linejoin={strokeLinejoin(el)}
  />
  {#if shader?.still}
    <!-- the shader's still frame (an HTML export drops it and keeps the gradient); under every
         stroke, which it would otherwise cover inside the outline -->
    <defs>
      <clipPath id="{gradientId}-shader">
        <path d={geometry.d} fill-rule={geometry.fillRule} />
      </clipPath>
    </defs>
    <image
      data-shader-still
      href={shader.still}
      width="100"
      height="100"
      preserveAspectRatio="none"
      clip-path="url(#{gradientId}-shader)"
    />
    {#if strokePaint !== 'none' && geometry.line === undefined && !bands.length && !byPieces && !fade}
      <path
        d={geometry.d}
        fill="none"
        stroke={strokePaint}
        stroke-width={el.strokeWidth}
        stroke-dasharray={dash}
        vector-effect="non-scaling-stroke"
        stroke-linecap={strokeLinecap(el)}
        stroke-linejoin={strokeLinejoin(el)}
      />
    {/if}
  {/if}
  {#if masked}
    <defs>
      <!-- the pieces drawn solid and a little wider: the draw reveals the dashes as they lie -->
      <mask
        id="{gradientId}-draw"
        maskUnits="userSpaceOnUse"
        x="-10000"
        y="-10000"
        width="20100"
        height="20100"
      >
        {#each pieces as d, k (k)}
          <path
            data-motion-part="piece-{k}"
            {d}
            fill="none"
            stroke="#fff"
            stroke-width={el.strokeWidth + 2}
            vector-effect="non-scaling-stroke"
            stroke-linecap={strokeLinecap(el)}
            stroke-linejoin={strokeLinejoin(el)}
          />
        {/each}
      </mask>
    </defs>
    <g mask="url(#{gradientId}-draw)">
      <path
        d={outline}
        mask={fade ? `url(#${gradientId}-fade)` : undefined}
        fill="none"
        stroke={strokePaint}
        stroke-width={el.strokeWidth}
        stroke-dasharray={dash}
        vector-effect="non-scaling-stroke"
        stroke-linecap={strokeLinecap(el)}
        stroke-linejoin={strokeLinejoin(el)}
      />
    </g>
  {:else if pieces.length > 1}
    {#each pieces as d, k (k)}
      <path
        data-motion-part="piece-{k}"
        {d}
        fill="none"
        stroke={strokePaint}
        stroke-width={el.strokeWidth}
        vector-effect="non-scaling-stroke"
        stroke-linecap={strokeLinecap(el)}
        stroke-linejoin={strokeLinejoin(el)}
      />
    {/each}
  {/if}
  {#if filled}
    <!-- a preset's shaded parts: its fill, darker or lighter -->
    {#each geometry.shades ?? [] as part, i (i)}
      <path d={part.d} fill={SHADES[part.shade].color} fill-opacity={SHADES[part.shade].opacity} />
    {/each}
  {/if}
  {#if el.bevel && filled}
    <!-- PowerPoint's top bevel, approximated: a lit band inside the edge -->
    <path
      data-bevel={el.bevel.preset}
      d={geometry.d}
      fill="none"
      stroke="url(#{gradientId}-bevel)"
      stroke-width={el.bevel.width * 2}
      stroke-linejoin="round"
      vector-effect="non-scaling-stroke"
      clip-path="url(#{gradientId}-bevel-clip)"
    />
  {/if}
  {#if fade}
    <defs>
      <mask
        id="{gradientId}-fade"
        maskUnits="userSpaceOnUse"
        x="-100"
        y="-100"
        width="300"
        height="300"
      >
        <g transform="scale({100 / Math.max(el.width, 0.01)} {100 / Math.max(el.height, 0.01)})">
          {@html trustedHtml(fadeMask)}
        </g>
      </mask>
    </defs>
  {/if}
  {#if (geometry.line !== undefined || fade) && !bands.length && !drawn && !byPieces}
    <!-- a preset's own line, or a fading outline stroked apart from its fill -->
    <path
      d={outline}
      mask={fade ? `url(#${gradientId}-fade)` : undefined}
      fill="none"
      stroke={strokePaint}
      stroke-width={el.strokeWidth}
      stroke-dasharray={dash}
      vector-effect="non-scaling-stroke"
      stroke-linecap={strokeLinecap(el)}
      stroke-linejoin={strokeLinejoin(el)}
    />
  {/if}
  {#if bands.length}
    <path
      d={outline}
      fill="none"
      stroke={strokePaint}
      stroke-width={el.strokeWidth}
      stroke-dasharray={dash}
      vector-effect="non-scaling-stroke"
      stroke-linecap={strokeLinecap(el)}
      stroke-linejoin={strokeLinejoin(el)}
      mask="url(#{gradientId}-bands)"
      data-compound={el.strokeCompound}
    />
  {/if}
  {#if drawn}
    <!-- the drawing is in px: undo the 0–100 box's stretch -->
    <g
      data-drawn={el.strokeKind}
      transform="scale({100 / Math.max(el.width, 0.01)} {100 / Math.max(el.height, 0.01)})"
    >
      {@html trustedHtml(drawn)}
    </g>
  {/if}
</svg>
{#if special?.inner}
  <!-- an inner shadow: what the offset silhouette leaves of the shape, blurred and clipped -->
  <svg
    aria-hidden="true"
    data-shadow="inner"
    viewBox="0 0 {el.width} {el.height}"
    style:position="absolute"
    style:left="0"
    style:top="0"
    style:width="100%"
    style:height="100%"
    style:pointer-events="none"
  >
    <defs>
      <clipPath id="{shadowId}-clip">
        <path d={geometry.d} transform={silhouette} fill-rule={geometry.fillRule} />
      </clipPath>
      <mask
        id="{shadowId}-mask"
        maskUnits="userSpaceOnUse"
        x={-pad}
        y={-pad}
        width={el.width + 2 * pad}
        height={el.height + 2 * pad}
      >
        <rect
          x={-pad}
          y={-pad}
          width={el.width + 2 * pad}
          height={el.height + 2 * pad}
          fill="#fff"
        />
        <g transform="translate({special.x} {special.y})">
          <path d={geometry.d} transform={silhouette} fill="#000" fill-rule={geometry.fillRule} />
        </g>
      </mask>
      <filter id={shadowId} x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation={special.blur / 2} />
      </filter>
    </defs>
    <g clip-path="url(#{shadowId}-clip)">
      <g filter="url(#{shadowId})">
        <rect
          x={-pad}
          y={-pad}
          width={el.width + 2 * pad}
          height={el.height + 2 * pad}
          fill={special.color}
          mask="url(#{shadowId}-mask)"
        />
      </g>
    </g>
  </svg>
{/if}
