<!-- SPDX-License-Identifier: Apache-2.0 -->
<svelte:options namespace="svg" />

<script lang="ts">
  import { getContext } from 'svelte'
  import type { NodeId, Project } from '../../model/types'
  import CanvasNode from './CanvasNode.svelte'
  import { drawnPath } from '../../engine/path-edit'
  import { arcPathData, isPartialEllipse } from '../../model/arc'
  import { clipShapeOf, drawnChildren, maskLayerOf, maskRegion } from '../../model/clip'
  import { drawnMarkup } from '../../io/svg-preserve'
  import { FIRST_DRAW, type FirstDraw } from './first-draw.svelte'
  import {
    clipId,
    effectAttributes,
    maskId,
    GHOST_RENDER,
    polygonPoints,
    RENDER_ID_PREFIX,
    shapeAttributes,
    TEXT_DRAFT,
    transformToSvg,
    type TextDraftView,
  } from './scene'

  let {
    nodes,
    id,
    ancestors = new Set(),
  }: {
    nodes: Project['nodes']
    id: NodeId
    ancestors?: ReadonlySet<NodeId>
  } = $props()

  const idPrefix = getContext<string | undefined>(RENDER_ID_PREFIX) ?? ''
  // an onion-skin ghost: no node ids, so nothing finds it as the node (scene.ts)
  const ghost = getContext<boolean | undefined>(GHOST_RENDER) === true
  const firstDraw = getContext<FirstDraw | undefined>(FIRST_DRAW)
  const textDraft = getContext<TextDraftView | undefined>(TEXT_DRAFT)
  const node = $derived(nodes[id])
  // a text being edited in place is drawn with what is typed (scene.ts, TEXT_DRAFT)
  const editing = $derived(!ghost && textDraft?.id() === id)
  const shownText = $derived(editing ? textDraft!.value() : node?.type === 'text' ? node.text : '')
  // a string, so an edit of anything else leaves what is drawn alone
  const markup = $derived(node?.type === 'foreign' ? node.markup : '')
  const transform = $derived(node && transformToSvg(node.transform))
  // a clone (`<use>`) shows the element with the id, so that one carries the transform
  const named = $derived(node?.attrs?.id !== undefined)
  const shape = $derived.by(() => {
    if (!node || node.type === 'group' || node.type === 'foreign') return {}
    const attributes = shapeAttributes(node, idPrefix)
    if (!named) return attributes
    return { ...attributes, transform: `${transform} ${attributes.transform ?? ''}`.trim() }
  })
  // where the shape is drawn in its own coordinates (docs/spec/svg-editor.md, Source coordinates)
  const x = $derived(node?.origin?.x ?? 0)
  const y = $derived(node?.origin?.y ?? 0)
  const nextAncestors = $derived(new Set(ancestors).add(id))
  const maskLayer = $derived(maskLayerOf({ nodes }, node))
  // a kept clip-path (preserved attributes) stays unless the group is a clipping group
</script>

{#if node && node.visible && !ancestors.has(id)}
  {#if node.type === 'group'}
    {@const children = drawnChildren({ nodes }, node)}
    {#if maskLayer}
      <!-- a sibling, so the masked group never contains its own mask -->
      <mask
        {...maskRegion({ nodes }, maskLayer)}
        id={maskId(node.id, idPrefix)}
        style:mask-type={node.mask === 'alpha' ? 'alpha' : undefined}
      >
        <CanvasNode {nodes} id={maskLayer.id} ancestors={nextAncestors} />
      </mask>
    {/if}
    <g
      {...shapeAttributes(node, idPrefix)}
      {...clipShapeOf({ nodes }, node) ? { 'clip-path': `url(#${clipId(node.id, idPrefix)})` } : {}}
      {...maskLayer ? { mask: `url(#${maskId(node.id, idPrefix)})` } : {}}
      data-node-id={ghost ? undefined : node.id}
      data-node-type={ghost ? undefined : node.type}
      {transform}
      style:pointer-events={node.locked ? 'none' : undefined}
      opacity={node.opacity}
    >
      {#each firstDraw ? firstDraw.of(children) : children as childId (childId)}
        <CanvasNode {nodes} id={childId} ancestors={nextAncestors} />
      {/each}
    </g>
  {:else if node.type === 'foreign'}
    <g
      {...effectAttributes(node, idPrefix)}
      data-node-id={ghost ? undefined : node.id}
      data-node-type={ghost ? undefined : node.type}
      {transform}
      style:pointer-events={node.locked ? 'none' : undefined}
      opacity={node.opacity}
      {@attach (element: Element) => element.replaceChildren(...drawnMarkup(markup))}
    ></g>
  {:else}
    <g
      data-node-id={ghost ? undefined : node.id}
      data-node-type={ghost ? undefined : node.type}
      transform={named ? undefined : transform}
      style:pointer-events={node.locked ? 'none' : undefined}
    >
      {#if node.type === 'rect'}
        <rect
          {...shape}
          {x}
          {y}
          width={node.width}
          height={node.height}
          rx={node.rx}
          ry={node.ry}
        />
      {:else if isPartialEllipse(node)}
        <path {...shape} d={arcPathData(node, { x, y })} />
      {:else if node.type === 'ellipse'}
        <ellipse {...shape} cx={x} cy={y} rx={node.rx} ry={node.ry} />
      {:else if node.type === 'line'}
        <line {...shape} x1={x} y1={y} x2={x + node.x2} y2={y + node.y2} />
      {:else if node.type === 'polygon' && node.closed}
        <polygon {...shape} points={polygonPoints(node.points)} />
      {:else if node.type === 'polygon'}
        <polyline {...shape} points={polygonPoints(node.points)} />
      {:else if node.type === 'path' || node.type === 'shape'}
        <path {...shape} d={drawnPath(node, node.d)} />
      {:else if node.type === 'text'}
        <text
          {...shape}
          {x}
          {y}
          font-family={node.fontFamily}
          font-size={node.fontSize}
          font-weight={node.fontWeight}
          text-anchor={node.textAnchor}>{shownText}</text
        >
      {:else if node.type === 'image'}
        <image {...shape} {x} {y} href={node.href} width={node.width} height={node.height} />
      {/if}
    </g>
  {/if}
{/if}
