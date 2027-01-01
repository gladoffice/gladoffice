<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onPressOutside } from '@gladoffice/ui/popover-dismiss'
  import { menuAt, submenuOf } from '@gladoffice/ui/menu-position'
  import type { NodeId } from '../../model/types'
  import { setNodesBone } from '../../store/bone-actions'
  import { traceImage } from '../../store/trace-actions'
  import { makeArtboards } from '../../store/artboard-actions'
  import { getEditor } from '../../store/editor.svelte'
  import {
    arrangeSelection,
    deleteSelection,
    duplicateSelection,
    groupSelection,
    ungroupSelection,
  } from '../../store/editor-actions'
  import type { ArrangeDirection } from '../../store/structure-commands'
  import { focusCanvas } from '../../utils/focus-canvas'
  import { boneEntries, indentedName } from '../BonesPanel/tree'
  import Icon from '../Icon.svelte'
  import '../../i18n/en-late'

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
  let boneTrigger = $state<HTMLButtonElement>()

  const ARRANGE: [ArrangeDirection, string][] = [
    ['forward', 'menu.edit.bringForward'],
    ['backward', 'menu.edit.sendBackward'],
    ['front', 'menu.edit.bringToFront'],
    ['back', 'menu.edit.sendToBack'],
  ]

  $effect(() =>
    onPressOutside(
      () => element,
      () => onClose(),
      { capture: false },
    ),
  )

  function run(action: () => void) {
    action()
    // the pressed entry has the focus and goes: with it on nothing, Ctrl+Z would do nothing
    focusCanvas(element)
    onClose()
  }
</script>

{#if contextNode}
  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <!-- on the canvas the menu sits inside the viewport: its pointer-down must not start a
       canvas gesture, whose pointer capture would take the click from the item -->
  <div
    class="layer-context-menu"
    role="menu"
    {@attach menuAt({ x, y })}
    oncontextmenu={(event) => event.preventDefault()}
    onpointerdown={(event) => event.stopPropagation()}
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
    {#if contextNode.type === 'image'}
      <div role="separator"></div>
      <button
        type="button"
        role="menuitem"
        onclick={() => run(() => void traceImage(editor, nodeId))}
        >{t('menu.edit.traceImage')}</button
      >
    {/if}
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
    <button type="button" role="menuitem" onclick={() => run(() => makeArtboards(editor))}
      >{t('artboards.make')}</button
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
        bind:this={boneTrigger}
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
          {@attach submenuOf(boneTrigger)}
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
