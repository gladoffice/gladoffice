<!-- SPDX-License-Identifier: Apache-2.0 -->
<script module lang="ts">
  import type { SceneNode } from '../model/types'
  import * as lucide from '../vendor/lucide/icons'
  import type { IconNode } from '../vendor/lucide/icons'

  export type IconName =
    | 'alignBottom'
    | 'alignCenterX'
    | 'alignCenterY'
    | 'alignLeft'
    | 'alignRight'
    | 'alignTop'
    | 'anchorCorner'
    | 'anchorSmooth'
    | 'anchorSymmetric'
    | 'bone'
    | 'booleanExclude'
    | 'booleanIntersect'
    | 'booleanSubtract'
    | 'booleanUnion'
    | 'chevronDown'
    | 'chevronRight'
    | 'close'
    | 'code'
    | 'distributeHorizontal'
    | 'distributeVertical'
    | 'ellipse'
    | 'error'
    | 'eye'
    | 'eyeOff'
    | 'foreign'
    | 'group'
    | 'hand'
    | 'image'
    | 'info'
    | 'line'
    | 'lock'
    | 'loop'
    | 'minus'
    | 'modeAnimate'
    | 'modeDesign'
    | 'node'
    | 'path'
    | 'pause'
    | 'pen'
    | 'play'
    | 'plus'
    | 'polygon'
    | 'record'
    | 'rect'
    | 'select'
    | 'shapes'
    | 'snap'
    | 'start'
    | 'text'
    | 'unlock'
    | 'warning'

  /** The icon each layer type wears in the layer lists and the inspector. */
  export const NODE_ICONS: Record<SceneNode['type'], IconName> = {
    group: 'group',
    rect: 'rect',
    ellipse: 'ellipse',
    line: 'line',
    polygon: 'polygon',
    path: 'path',
    shape: 'shapes',
    text: 'text',
    image: 'image',
    foreign: 'foreign',
  }

  /** Lucide icons, as the other GladOffice editors use; the rest are drawn below. */
  const LUCIDE: Partial<Record<IconName, IconNode>> = {
    select: lucide.MousePointer2,
    node: lucide.SplinePointer,
    rect: lucide.Square,
    ellipse: lucide.Circle,
    line: lucide.Slash,
    polygon: lucide.Pentagon,
    shapes: lucide.Shapes,
    pen: lucide.PenTool,
    path: lucide.Spline,
    text: lucide.Type,
    hand: lucide.Hand,
    group: lucide.Group,
    image: lucide.Image,
    foreign: lucide.Code,
    code: lucide.CodeXml,
    eye: lucide.Eye,
    eyeOff: lucide.EyeOff,
    lock: lucide.Lock,
    unlock: lucide.LockOpen,
    play: lucide.Play,
    pause: lucide.Pause,
    start: lucide.SkipBack,
    loop: lucide.Repeat,
    record: lucide.Circle,
    snap: lucide.Magnet,
    plus: lucide.Plus,
    minus: lucide.Minus,
    close: lucide.X,
    chevronDown: lucide.ChevronDown,
    chevronRight: lucide.ChevronRight,
    alignLeft: lucide.AlignStartVertical,
    alignCenterX: lucide.AlignCenterVertical,
    alignRight: lucide.AlignEndVertical,
    alignTop: lucide.AlignStartHorizontal,
    alignCenterY: lucide.AlignCenterHorizontal,
    alignBottom: lucide.AlignEndHorizontal,
    distributeHorizontal: lucide.AlignHorizontalDistributeCenter,
    distributeVertical: lucide.AlignVerticalDistributeCenter,
    warning: lucide.TriangleAlert,
    error: lucide.CircleX,
    info: lucide.Info,
    bone: lucide.Bone,
    booleanUnion: lucide.SquaresUnite,
    booleanSubtract: lucide.SquaresSubtract,
    booleanIntersect: lucide.SquaresIntersect,
    booleanExclude: lucide.SquaresExclude,
  }
</script>

<script lang="ts">
  let { name }: { name: IconName } = $props()

  const shape = $derived(LUCIDE[name])
</script>

<svg
  class={['ui-icon', `ui-icon-${name}`]}
  xmlns="http://www.w3.org/2000/svg"
  viewBox="0 0 24 24"
  aria-hidden="true"
  focusable="false"
>
  {#if shape}
    {#each shape as [tag, attrs], index (index)}
      <svelte:element this={tag} {...attrs} />
    {/each}
  {:else if name === 'anchorCorner'}<rect x="6" y="6" width="12" height="12" />
  {:else if name === 'anchorSmooth'}<circle cx="12" cy="12" r="6" />
  {:else if name === 'anchorSymmetric'}<circle cx="12" cy="12" r="6" /><circle
      cx="12"
      cy="12"
      r="1.8"
      fill="currentColor"
      stroke="none"
    />
  {:else if name === 'modeDesign'}<path d="M2 20Q12-4 22 20" /><path
      d="M5.5 8H10M14 8h4.5"
    /><circle cx="12" cy="8" r="2" /><circle cx="4" cy="8" r="1.5" /><circle
      cx="20"
      cy="8"
      r="1.5"
    />
  {:else if name === 'modeAnimate'}<circle cx="16" cy="4.5" r="2" /><path
      d="M15 8l-2 6M15 8l3.5 2.5M15 8l-3.5 1.5L10 12M13 14l3.5 2.5-1 4.5M13 14l-2.5 4-3 .5M2 8h4M1 12h4M2 16h3"
    />
  {/if}
</svg>
