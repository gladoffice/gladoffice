<!-- SPDX-License-Identifier: Apache-2.0 -->
<script module lang="ts">
  import type { Vec2 } from '../../model/types'

  /** Space kept between a menu and the window edge, in CSS pixels. */
  const EDGE = 8

  /** Moves a menu opened at `point` so all of it stays inside the window. */
  export function clampMenuPosition(
    point: Vec2,
    size: { width: number; height: number },
    windowWidth: number,
    windowHeight: number,
  ): Vec2 {
    return {
      x: Math.max(EDGE, Math.min(point.x, windowWidth - size.width - EDGE)),
      y: Math.max(EDGE, Math.min(point.y, windowHeight - size.height - EDGE)),
    }
  }
</script>

<script lang="ts">
  import { on } from 'svelte/events'
  import type { NodeId } from '../../model/types'
  import { setNodesBone } from '../../store/bone-actions'
  import { getEditor } from '../../store/editor.svelte'
  import {
    arrangeSelection,
    deleteSelection,
    duplicateSelection,
    groupSelection,
    ungroupSelection,
  } from '../../store/editor-actions'
  import type { ArrangeDirection } from '../../store/structure-commands'
  import { boneEntries, indentedName } from '../BonesPanel/tree'
  import Icon from '../Icon.svelte'

  /**
   * The layer menu of a right-click, on a layer row or on a shape on the canvas
   * (docs/spec/svg-editor.md, Context menu). It acts on the selection.
   */
  let { x, y, nodeId, onClose }: { x: number; y: number; nodeId: NodeId; onClose(): void } =
    $props()

  const editor = getEditor()
  const { t } = editor
  const project = $derived(editor.document.project)
  const selectedIds = $derived(editor.selection.selectedIds)
  const contextNode = $derived(project.nodes[nodeId])
  const bones = $derived(boneEntries(project))
  let boneSubmenuOpen = $state(false)
  let element = $state<HTMLDivElement>()
  // svelte-ignore state_referenced_locally
  let position = $state({ x, y })

  const ARRANGE: [ArrangeDirection, string][] = [
    ['forward', 'menu.edit.bringForward'],
    ['backward', 'menu.edit.sendBackward'],
    ['front', 'menu.edit.bringToFront'],
    ['back', 'menu.edit.sendToBack'],
  ]

  // Opened at the pointer, then moved inside the window once its size is known.
  $effect(() => {
    if (!element) return
    const bounds = element.getBoundingClientRect()
    position = clampMenuPosition({ x, y }, bounds, window.innerWidth, window.innerHeight)
  })

  $effect(() =>
    on(window, 'pointerdown', (event) => {
      if (!element?.contains(event.target as Node)) onClose()
    }),
  )

  function run(action: () => void) {
    action()
    onClose()
  }
</script>

{#if contextNode}
  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <div
    class="layer-context-menu"
    role="menu"
    style:left="{position.x}px"
    style:top="{position.y}px"
    oncontextmenu={(event) => event.preventDefault()}
    bind:this={element}
  >
    <button type="button" role="menuitem" onclick={() => run(() => duplicateSelection(editor))}
      >{t('menu.edit.duplicate')}</button
    >
    <button
      class="is-danger"
      type="button"
      role="menuitem"
      onclick={() => run(() => deleteSelection(editor))}>{t('menu.edit.delete')}</button
    >
    <div role="separator"></div>
    <button type="button" role="menuitem" onclick={() => run(() => groupSelection(editor))}
      >{t('menu.edit.group')}</button
    >
    <button
      type="button"
      role="menuitem"
      disabled={contextNode.type !== 'group' &&
        !selectedIds.some((id) => project.nodes[id]?.type === 'group')}
      onclick={() => run(() => ungroupSelection(editor))}>{t('menu.edit.ungroup')}</button
    >
    <div role="separator"></div>
    {#each ARRANGE as [direction, label] (direction)}
      <button
        type="button"
        role="menuitem"
        onclick={() => run(() => arrangeSelection(editor, direction))}>{t(label)}</button
      >
    {/each}
    <div role="separator"></div>
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="layer-submenu-wrap"
      onpointerenter={() => {
        if (bones.length > 0) boneSubmenuOpen = true
      }}
    >
      <button
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={boneSubmenuOpen}
        disabled={bones.length === 0}
        onclick={() => {
          boneSubmenuOpen = true
        }}><span>{t('bones.attachTo')}</span><Icon name="chevronRight" /></button
      >
      {#if boneSubmenuOpen}
        <div
          class="layer-context-menu layer-bone-submenu"
          role="menu"
          aria-label={t('bones.attachTo')}
        >
          {#each bones as entry (entry.bone.id)}
            <button
              type="button"
              role="menuitem"
              onclick={() => run(() => setNodesBone(editor, selectedIds, entry.bone.id))}
              >{indentedName(entry)}</button
            >
          {/each}
        </div>
      {/if}
    </div>
    <button
      type="button"
      role="menuitem"
      disabled={!selectedIds.some((id) => project.nodes[id]?.boneId)}
      onclick={() => run(() => setNodesBone(editor, selectedIds, null))}>{t('bones.detach')}</button
    >
  </div>
{/if}
