<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import CanvasScrollbars from '@gladoffice/ui/svelte/CanvasScrollbarsLazy.svelte'
  import { editor, FIT_MARGIN, VIDEO_FIT_MARGIN } from '../../store/editorStore.svelte'
  import { isVideo } from '../../video/model'
  import LazyPart from '../LazyPart.svelte'
  import { lazyParts } from '../lazy-parts'
  import CropOverlay from './CropOverlay.svelte'
  import PlaceholderUpload from './PlaceholderUpload.svelte'
  import PointsOverlay from './PointsOverlay.svelte'

  /**
   * The canvas's editing marks over the page (crop, Edit Points, Living Photo, upload) and its
   * scrollbars (docs/spec/editors/design-editing.md, Canvas scrollbars). `width` and `height`
   * are the page as drawn (a website's preview width while it is previewed).
   */
  let { width, height }: { width: number; height: number } = $props()
</script>

<CropOverlay />
<PointsOverlay />
{#if lazyParts.livingOverlay && editor.activePanel === 'living'}
  <!-- Living Photo's masks, horizon and sun, only while its panel is open -->
  <LazyPart part={lazyParts.livingOverlay} />
{/if}
<PlaceholderUpload />
<CanvasScrollbars
  view={editor.viewportSize}
  content={{
    x: editor.pan.x,
    y: editor.pan.y,
    width: width * editor.zoom,
    height: height * editor.zoom,
  }}
  margin={isVideo(editor.doc) ? VIDEO_FIT_MARGIN : FIT_MARGIN}
  onPan={(dx, dy) => (editor.pan = { x: editor.pan.x + dx, y: editor.pan.y + dy })}
/>
