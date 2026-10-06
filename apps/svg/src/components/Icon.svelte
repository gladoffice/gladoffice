<script module lang="ts">
  import type { SceneNode } from '../model/types'

  export type IconName =
    | 'alignBottom' | 'alignCenterX' | 'alignCenterY' | 'alignLeft' | 'alignRight' | 'alignTop'
    | 'anchorCorner' | 'anchorSmooth' | 'anchorSymmetric'
    | 'chevronDown' | 'chevronRight' | 'close' | 'distributeHorizontal' | 'distributeVertical'
    | 'ellipse' | 'error' | 'eye' | 'eyeOff' | 'foreign' | 'group' | 'hand' | 'image' | 'info'
    | 'line' | 'lock' | 'loop' | 'minus' | 'node' | 'path' | 'pause' | 'pen' | 'play' | 'plus'
    | 'polygon' | 'record' | 'rect' | 'select' | 'snap' | 'start' | 'text' | 'unlock' | 'warning'
    | 'zoomIn' | 'zoomOut'

  /** The icon each layer type wears in the layer lists and the inspector. */
  export const NODE_ICONS: Record<SceneNode['type'], IconName> = {
    group: 'group', rect: 'rect', ellipse: 'ellipse', line: 'line', polygon: 'polygon',
    path: 'path', text: 'text', image: 'image', foreign: 'foreign',
  }
</script>

<script lang="ts">
  let { name }: { name: IconName } = $props()
</script>

<svg class="ui-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
  {#if name === 'select'}<path d="M3 2.5 12.5 8.5 8.8 9.4 11 13.2 9.3 14 7.2 10.2 4.3 12.6Z" />
  {:else if name === 'rect'}<rect x="2.5" y="3.5" width="11" height="9" rx="1" />
  {:else if name === 'ellipse'}<ellipse cx="8" cy="8" rx="5.5" ry="4.5" />
  {:else if name === 'line'}<path d="M3 13 13 3" />
  {:else if name === 'polygon'}<path d="M8 2.5 13.5 6.5 11.4 13 4.6 13 2.5 6.5Z" />
  {:else if name === 'pen'}<path d="M3 13C5 7 9 7 13 3" /><circle cx="3" cy="13" r="1.2" /><circle cx="13" cy="3" r="1.2" />
  {:else if name === 'node'}<path d="M3 12.5C6 12.5 10 9.5 13 3.5" /><rect x="1.5" y="11" width="3" height="3" /><rect x="11.5" y="2" width="3" height="3" />
  {:else if name === 'path'}<path d="M2.5 12.5C4.8 6.5 10.2 9.5 13.5 3.5" /><circle cx="2.5" cy="12.5" r="1" /><circle cx="13.5" cy="3.5" r="1" />
  {:else if name === 'text'}<path d="M3.5 4H12.5M8 4V13" />
  {:else if name === 'hand'}<path d="M5 8.5V4.2a1 1 0 0 1 2 0V8M7 7.5V3.2a1 1 0 0 1 2 0V8M9 7.8V4.2a1 1 0 0 1 2 0V9M11 8.4V6.2a1 1 0 0 1 2 0v4.3c0 2.5-2 4-4.5 4-2 0-3.2-1-4.2-2.6L2.8 9.2a1 1 0 0 1 1.7-1.1L5 9.3" />
  {:else if name === 'foreign'}<path d="M6 4.5 2.5 8 6 11.5M10 4.5 13.5 8 10 11.5" />
  {:else if name === 'group'}<path d="M3 5.5 8 3l5 2.5v5L8 13l-5-2.5ZM3 5.5 8 8l5-2.5M8 8v5" />
  {:else if name === 'image'}<rect x="2.5" y="3" width="11" height="10" rx="1" /><circle cx="5.5" cy="6" r="1" /><path d="m3.5 11 3-3 2 2 1.5-1.5 2.5 2.5" />
  {:else if name === 'chevronDown'}<path d="m4 6 4 4 4-4" />
  {:else if name === 'chevronRight'}<path d="m6 4 4 4-4 4" />
  {:else if name === 'eye'}<path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8s-2.5 4.5-6.5 4.5S1.5 8 1.5 8Z" /><circle cx="8" cy="8" r="2" />
  {:else if name === 'eyeOff'}<path d="M2 2l12 12M6.3 3.8A7.4 7.4 0 0 1 8 3.5c4 0 6.5 4.5 6.5 4.5a10 10 0 0 1-1.8 2.4M9.6 12.3A7.5 7.5 0 0 1 8 12.5C4 12.5 1.5 8 1.5 8a10 10 0 0 1 1.7-2.3" />
  {:else if name === 'lock'}<rect x="3.5" y="7" width="9" height="6.5" rx="1" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
  {:else if name === 'unlock'}<rect x="3.5" y="7" width="9" height="6.5" rx="1" /><path d="M10.5 7V5a2.5 2.5 0 0 0-4.7-1.2" />
  {:else if name === 'start'}<path d="M4 3v10" /><path d="m12 3.5-5.5 4.5 5.5 4.5Z" />
  {:else if name === 'play'}<path d="m5 3.2 7.5 4.8L5 12.8Z" fill="currentColor" />
  {:else if name === 'pause'}<path d="M5.5 3.5v9M10.5 3.5v9" />
  {:else if name === 'loop'}<path d="M3 7V6a3 3 0 0 1 3-3h7M13 3l-2-2M13 3l-2 2M13 9v1a3 3 0 0 1-3 3H3M3 13l2 2M3 13l2-2" />
  {:else if name === 'record'}<circle cx="8" cy="8" r="4" fill="currentColor" stroke="none" />
  {:else if name === 'snap'}<path d="M3 3v10M13 3v10M6 8h4" /><path d="m8 6-2 2 2 2" />
  {:else if name === 'zoomOut'}<circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3M4.8 7h4.4" />
  {:else if name === 'zoomIn'}<circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3M4.8 7h4.4M7 4.8v4.4" />
  {:else if name === 'plus'}<path d="M8 3.5v9M3.5 8h9" />
  {:else if name === 'minus'}<path d="M3.5 8h9" />
  {:else if name === 'close'}<path d="m4 4 8 8M12 4l-8 8" />
  {:else if name === 'alignLeft'}<path d="M3 2.5v11" /><path d="M5.5 5h7M5.5 10h4.5" />
  {:else if name === 'alignCenterX'}<path d="M8 2v12" stroke-dasharray="1.5 2" /><path d="M3 5h10M5 10h6" />
  {:else if name === 'alignRight'}<path d="M13 2.5v11" /><path d="M3.5 5h7M6 10h4.5" />
  {:else if name === 'alignTop'}<path d="M2.5 3h11" /><path d="M5 5.5v7M10 5.5V10" />
  {:else if name === 'alignCenterY'}<path d="M2 8h12" stroke-dasharray="1.5 2" /><path d="M5 3v10M10 5v6" />
  {:else if name === 'alignBottom'}<path d="M2.5 13h11" /><path d="M5 3.5v7M10 6v4.5" />
  {:else if name === 'distributeHorizontal'}<path d="M2.5 3v10M13.5 3v10M8 4.5v7" /><path d="m5 8 1.5-1.5M5 8l1.5 1.5M11 8 9.5 6.5M11 8 9.5 9.5" />
  {:else if name === 'distributeVertical'}<path d="M3 2.5h10M3 13.5h10M4.5 8h7" /><path d="m8 5-1.5 1.5M8 5l1.5 1.5M8 11 6.5 9.5M8 11l1.5-1.5" />
  {:else if name === 'warning'}<path d="M8 2.2 14 13H2Z" /><path d="M8 6v3.5M8 11.5v.1" />
  {:else if name === 'error'}<circle cx="8" cy="8" r="5.5" /><path d="m6 6 4 4M10 6l-4 4" />
  {:else if name === 'info'}<circle cx="8" cy="8" r="5.5" /><path d="M8 7v4M8 5v.1" />
  {:else if name === 'anchorCorner'}<rect x="4" y="4" width="8" height="8" />
  {:else if name === 'anchorSmooth'}<circle cx="8" cy="8" r="4" />
  {:else if name === 'anchorSymmetric'}<circle cx="8" cy="8" r="4" /><circle cx="8" cy="8" r="1.2" fill="currentColor" stroke="none" />
  {/if}
</svg>
