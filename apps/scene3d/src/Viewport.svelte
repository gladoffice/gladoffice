<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { SceneController } from './controller.svelte'
  import { createView } from './core'

  /**
   * The viewport (docs/spec/scene3d.md, The editor › Viewport): `SceneView`'s canvas. A click
   * picks (Shift adds), a click on nothing clears the selection; a model file dropped on it
   * joins the scene. A press on it closes an open drawer (the narrow layout). While the
   * browser has taken the WebGL context away, it says so until the context is back.
   */
  let { controller }: { controller: SceneController } = $props()
  const c = $derived(controller)

  let host = $state<HTMLDivElement>()
  let failed = $state('')
  let lost = $state(false)
  let dropping = $state(false)

  // one view per editor: it depends on the host and the controller only
  $effect(() => {
    const element = host
    const controller = c
    if (!element) return
    return untrack(() => {
      let view: ReturnType<typeof createView>
      try {
        view = createView(controller.doc.root, { onTransform: controller.onTransform })
      } catch (error) {
        failed = error instanceof Error ? error.message : String(error)
        return
      }
      view.attach(element)
      controller.attachView(view)
      const canvas = view.canvas
      const onLost = () => (lost = true)
      const onRestored = () => {
        lost = false
        view.render()
      }
      canvas.addEventListener('webglcontextlost', onLost)
      canvas.addEventListener('webglcontextrestored', onRestored)
      return () => {
        canvas.removeEventListener('webglcontextlost', onLost)
        canvas.removeEventListener('webglcontextrestored', onRestored)
        controller.attachView(null)
        view.dispose()
      }
    })
  })

  // the canvas takes the focus and the keys, so it has the name too
  $effect(() => c.view?.canvas.setAttribute('aria-label', c.t('viewport')))

  /**
   * a press on the 3D view itself: not on the panels over it (edit mode's tool strip and
   * panel), whose clicks must not pick in the view behind them
   */
  const onView = (event: Event) => event.target instanceof HTMLCanvasElement

  /** a press and release in about the same place is a click, not an orbit */
  let down: { x: number; y: number } | null = null
  function pointerdown(event: PointerEvent) {
    if (!onView(event)) return
    c.drawer = null
    if (event.button === 0) down = { x: event.clientX, y: event.clientY }
  }
  function pointerup(event: PointerEvent) {
    const start = down
    down = null
    if (!start || !host || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) return
    const box = host.getBoundingClientRect()
    // edit mode picks the mesh's vertices, edges and faces (editmode/)
    if (c.editMode)
      return c.editMode.click(
        event.clientX - box.left,
        event.clientY - box.top,
        event.shiftKey,
        event.altKey,
      )
    const id = c.view?.pick(event.clientX - box.left, event.clientY - box.top) ?? null
    c.click(id, event.shiftKey)
  }

  const hasFiles = (event: DragEvent) => [...(event.dataTransfer?.types ?? [])].includes('Files')
  function dragover(event: DragEvent) {
    if (!hasFiles(event)) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    dropping = true
  }
  async function drop(event: DragEvent) {
    if (!hasFiles(event)) return
    event.preventDefault()
    dropping = false
    const files = [...(event.dataTransfer?.files ?? [])].filter((f) =>
      /\.(?:glb|gltf|obj|stl)$/i.test(f.name),
    )
    if (!files.length) {
      c.message = c.t('notAModel')
      return
    }
    await c.addModels(
      await Promise.all(
        files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })),
      ),
    )
  }
</script>

<div
  class="s3-viewport"
  class:s3-dropping={dropping}
  bind:this={host}
  aria-label={c.t('viewport')}
  role="region"
  onpointerdowncapture={(event) => host && onView(event) && c.editMode?.pointerdown(event, host)}
  onpointerdown={pointerdown}
  onpointerup={pointerup}
  ondragover={dragover}
  ondragleave={() => (dropping = false)}
  ondrop={drop}
>
  {#if c.editMode && c.editModeUi}
    {@const EditModeUi = c.editModeUi}
    <EditModeUi session={c.editMode} />
  {/if}
  {#if failed}
    <p class="s3-failed" role="alert">{c.t('noWebgl')}</p>
  {:else if lost}
    <p class="s3-failed s3-lost" role="alert">{c.t('noWebgl')}</p>
  {/if}
</div>

<style>
  .s3-viewport {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    background: var(--canvas);
  }
  .s3-viewport :global(canvas) {
    display: block;
    width: 100%;
    height: 100%;
    outline: none;
  }
  .s3-viewport :global(canvas:focus-visible) {
    box-shadow: inset 0 0 0 2px var(--accent);
  }
  .s3-dropping {
    box-shadow: inset 0 0 0 3px var(--accent);
  }
  .s3-failed {
    margin: 24px;
    color: var(--text-secondary);
  }
  /* over the blank canvas */
  .s3-lost {
    position: absolute;
    inset: 0;
    margin: 0;
    padding: 24px;
    background: var(--canvas);
  }
</style>
