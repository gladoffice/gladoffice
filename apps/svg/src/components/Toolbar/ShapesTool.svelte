<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { submenuOf } from '@gladoffice/ui/menu-position'
  import { loadShapeKit, shapeKit } from '../../shapes/lazy.svelte'
  import { getEditor } from '../../store/editor.svelte'
  import Icon from '../Icon.svelte'

  /**
   * The tool rail's Basic shapes button and its flyout of the Design editor's gallery
   * (docs/spec/svg-editor.md, Basic shapes). The gallery loads on the first open.
   */
  const editor = getEditor()
  const { t } = editor

  let open = $state(false)
  let failed = $state(false)
  let button = $state<HTMLButtonElement>()
  let panel = $state<HTMLDivElement>()
  // the thumbnails are made once, when the gallery has arrived
  const groups = $derived(shapeKit.current?.shapeGallery() ?? [])

  function toggle() {
    open = !open
    if (!open) return
    failed = false
    loadShapeKit().catch(() => (failed = true))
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
      aria-busy={!shapeKit.current && !failed}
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
        <p class="shapes-flyout-error">{t('shapes.loadFailed')}</p>
      {/if}
      {#each groups as group (group.id)}
        <div class="shapes-flyout-group">{group.label}</div>
        <div class="shapes-flyout-grid">
          {#each group.shapes as shape (shape.id)}
            <button
              type="button"
              class="shapes-flyout-shape"
              data-shape={shape.id}
              title={shape.name}
              aria-label={shape.name}
              aria-pressed={editor.tool.active === 'shape' && editor.tool.shapeId === shape.id}
              onclick={() => pick(shape.id)}
            >
              <svg viewBox="0 0 100 100" aria-hidden="true">
                <path
                  transform="translate(0 {shape.y})"
                  d={shape.d}
                  fill={shape.line ? 'none' : 'currentColor'}
                  fill-rule={shape.fillRule}
                  stroke={shape.line ? 'currentColor' : 'none'}
                  stroke-width="5"
                />
              </svg>
            </button>
          {/each}
        </div>
      {/each}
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

  .shapes-flyout-group {
    padding: var(--space-2) var(--space-3) var(--space-1);
    color: var(--text-secondary);
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.025em;
    text-transform: uppercase;
  }

  .shapes-flyout-grid {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 2px;
    padding-inline: var(--space-2);
  }

  .shapes-flyout-shape {
    aspect-ratio: 1 / 1;
    padding: 5px;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-secondary);
    cursor: pointer;
  }

  .shapes-flyout-shape svg {
    display: block;
    width: 100%;
    height: 100%;
  }

  .shapes-flyout-shape[aria-pressed='true'] {
    background: var(--svg-accent-soft);
    color: var(--svg-accent);
  }

  .shapes-flyout-error {
    margin: var(--space-2) var(--space-3);
    color: var(--text-secondary);
  }

  @media (hover: hover) {
    .shapes-flyout-shape:hover {
      background: var(--svg-accent-soft);
      color: var(--svg-accent);
    }
  }
</style>
