<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { submenuOf } from '@gladoffice/ui/menu-position'
  import { shapesGallery } from '../../lazy-parts'
  import { loadShapeKit, shapeKit } from '../../shapes/lazy.svelte'
  import { getEditor } from '../../store/editor.svelte'
  import Icon from '../Icon.svelte'

  /**
   * The tool rail's Basic shapes button and its flyout of the Design editor's gallery
   * (docs/spec/svg-editor.md, Basic shapes). The gallery and its thumbnails
   * (`ShapesGallery.svelte`) load on the first open.
   */
  const editor = getEditor()
  const { t } = editor

  let open = $state(false)
  let failed = $state(false)
  let button = $state<HTMLButtonElement>()
  let panel = $state<HTMLDivElement>()
  const ShapesGallery = $derived(shapeKit.current ? shapesGallery.component : undefined)

  function toggle() {
    open = !open
    if (!open) return
    failed = false
    Promise.all([loadShapeKit(), shapesGallery.load()]).catch(() => (failed = true))
  }

  function pick(shapeId: string) {
    editor.tool.shapeId = shapeId
    editor.tool.setTool('shape')
    open = false
    button?.focus()
  }

  function close() {
    open = false
    button?.focus()
  }

  // a press outside the button and the flyout closes it
  $effect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (target && (button?.contains(target) || panel?.contains(target))) return
      open = false
    }
    window.addEventListener('pointerdown', outside, true)
    return () => window.removeEventListener('pointerdown', outside, true)
  })
</script>

<div>
  <button
    bind:this={button}
    class={['tool-button gladoffice-tool-button', editor.tool.active === 'shape' && 'is-active']}
    type="button"
    data-command="svg.tool.shapes"
    aria-label={t('tool.shapes')}
    aria-haspopup="true"
    aria-expanded={open}
    title={t('tool.shapes')}
    onclick={toggle}
    onkeydown={(event) => {
      // the focus stays on the button when the keyboard opened the flyout
      if (open && event.key === 'Escape') {
        event.stopPropagation()
        close()
      }
    }}><Icon name="shapes" /></button
  >
  {#if open}
    <div
      bind:this={panel}
      class="shapes-flyout"
      role="dialog"
      aria-label={t('tool.shapes')}
      aria-busy={!ShapesGallery && !failed}
      tabindex="-1"
      onkeydown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          close()
        }
      }}
      {@attach submenuOf(button)}
    >
      {#if failed}
        <p class="shapes-flyout-error" role="alert">{t('shapes.loadFailed')}</p>
      {/if}
      {#if ShapesGallery}<ShapesGallery onPick={pick} />{/if}
    </div>
  {/if}
</div>

<style>
  .shapes-flyout {
    z-index: 30;
    width: 248px;
    max-height: 480px;
    padding: var(--space-1) 0 var(--space-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    box-shadow: var(--shadow-menu);
  }

  .shapes-flyout-error {
    margin: var(--space-2) var(--space-3);
    color: var(--text-secondary);
  }
</style>
