<!-- SPDX-License-Identifier: Apache-2.0 -->
<script module lang="ts">
  import { on } from 'svelte/events'
  import { SvelteSet } from 'svelte/reactivity'

  import { findParentId } from '../../model/geometry'
  import type { NodeId, Project, SceneNode } from '../../model/types'
  import { SetNodePropsCommand } from '../../store/commands'
  import {
    deleteSelection,
    duplicateSelection,
    groupSelection,
    ungroupSelection,
  } from '../../store/editor-actions'
  import { setNodesBone } from '../../store/bone-actions'
  import { ReorderCommand } from '../../store/structure-commands'
  import { boneEntries, indentedName } from '../BonesPanel/tree'
  import Icon, { NODE_ICONS } from '../Icon.svelte'

  interface DropTarget {
    nodeId: NodeId
    position: 'before' | 'inside' | 'after'
  }

  function destinationForDrop(project: Project, draggedId: NodeId, drop: DropTarget) {
    const target = project.nodes[drop.nodeId]
    if (!target) return null
    if (drop.position === 'inside' && target.type === 'group') {
      return { parentId: target.id, index: target.children.filter((id) => id !== draggedId).length }
    }
    const parentId = findParentId(project, target.id)
    const parent = parentId ? project.nodes[parentId] : null
    const siblings = parent?.type === 'group' ? parent.children : project.rootIds
    const withoutDragged = siblings.filter((id) => id !== draggedId)
    const targetIndex = withoutDragged.indexOf(target.id)
    if (targetIndex < 0) return null
    return {
      parentId,
      index: drop.position === 'before' ? targetIndex + 1 : targetIndex,
    }
  }
</script>

<script lang="ts">
  import { getEditor } from '../../store/editor.svelte'
  const editor = getEditor()
  const { t } = editor

  function execute(command: ReturnType<typeof SetNodePropsCommand>, label: string) {
    command.label = label
    editor.document.execute(command)
  }
  const project = $derived(editor.document.project)
  const selectedIds = $derived(editor.selection.selectedIds)
  const collapsed = new SvelteSet<NodeId>()
  let renaming = $state<{ id: NodeId; value: string } | null>(null)
  let contextMenu = $state<{ x: number; y: number; nodeId: NodeId } | null>(null)
  let contextMenuElement = $state<HTMLDivElement>()
  let draggedId = $state<NodeId | null>(null)
  let dropTarget = $state<DropTarget | null>(null)
  const contextNode = $derived(contextMenu ? project.nodes[contextMenu.nodeId] : null)
  const bones = $derived(boneEntries(project))
  let boneSubmenuOpen = $state(false)

  $effect(() => {
    if (!contextMenu) return
    return on(window, 'pointerdown', (event) => {
      if (!contextMenuElement?.contains(event.target as Node)) {
        contextMenu = null
        boneSubmenuOpen = false
      }
    })
  })

  function selectLayer(id: NodeId, event: MouseEvent) {
    if (event.shiftKey) {
      editor.selection.select(
        selectedIds.includes(id)
          ? selectedIds.filter((selectedId) => selectedId !== id)
          : [...selectedIds, id],
      )
    } else {
      editor.selection.select([id])
    }
  }

  function commitRename() {
    if (!renaming) return
    const value = renaming.value.trim()
    if (value && project.nodes[renaming.id]?.name !== value) {
      execute(SetNodePropsCommand([renaming.id], { name: value }), 'Rename layer')
    }
    renaming = null
  }

  function updateDropTarget(event: DragEvent & { currentTarget: HTMLElement }, node: SceneNode) {
    if (!draggedId || draggedId === node.id) return
    event.preventDefault()
    event.dataTransfer!.dropEffect = 'move'
    const bounds = event.currentTarget.getBoundingClientRect()
    const ratio = bounds.height === 0 ? 0.5 : (event.clientY - bounds.top) / bounds.height
    const position =
      node.type === 'group' && ratio >= 0.25 && ratio <= 0.75
        ? 'inside'
        : ratio < 0.5
          ? 'before'
          : 'after'
    dropTarget = { nodeId: node.id, position }
  }

  function performDrop(event: DragEvent) {
    event.preventDefault()
    if (!draggedId || !dropTarget) return
    const destination = destinationForDrop(project, draggedId, dropTarget)
    if (destination) {
      editor.document.execute(ReorderCommand(draggedId, destination.parentId, destination.index))
      editor.selection.select([draggedId])
    }
    draggedId = null
    dropTarget = null
  }

  function runFromMenu(action: () => void) {
    action()
    contextMenu = null
    boneSubmenuOpen = false
  }
</script>

{#snippet row(id: NodeId, depth: number, ancestors: Set<NodeId>)}
  {@const node = project.nodes[id]}
  {#if node && !ancestors.has(id)}
    {@const isCollapsed = collapsed.has(id)}
    {@const drop = dropTarget?.nodeId === id ? dropTarget.position : null}
    {@const attachedBone = node.boneId ? project.bones?.[node.boneId] : undefined}
    <div class="layer-branch">
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div
        class={[
          'layer-row',
          selectedIds.includes(id) && 'is-selected',
          drop && `is-drop-${drop}`,
          draggedId === id && 'is-dragging',
          attachedBone && 'is-attached',
        ]}
        style:--svg-layer-depth={depth}
        draggable={renaming?.id !== id}
        onclick={(event) => selectLayer(id, event)}
        ondblclick={() => {
          renaming = { id, value: node.name }
        }}
        oncontextmenu={(event) => {
          event.preventDefault()
          if (!selectedIds.includes(id)) editor.selection.select([id])
          contextMenu = { x: event.clientX, y: event.clientY, nodeId: id }
        }}
        ondragstart={(event) => {
          draggedId = id
          event.dataTransfer!.effectAllowed = 'move'
          event.dataTransfer!.setData('text/plain', id)
        }}
        ondragend={() => {
          draggedId = null
          dropTarget = null
        }}
        ondragover={(event) => updateDropTarget(event, node)}
        ondrop={performDrop}
      >
        {#if node.type === 'group'}
          <button
            class="layer-disclosure"
            type="button"
            aria-label={t(isCollapsed ? 'layers.expand' : 'layers.collapse', { name: node.name })}
            title={t(isCollapsed ? 'layers.expand' : 'layers.collapse', { name: node.name })}
            onclick={(event) => {
              event.stopPropagation()
              if (isCollapsed) collapsed.delete(id)
              else collapsed.add(id)
            }}><Icon name={isCollapsed ? 'chevronRight' : 'chevronDown'} /></button
          >
        {:else}
          <span class="layer-disclosure"></span>
        {/if}
        <span class="layer-type-icon" aria-hidden="true"><Icon name={NODE_ICONS[node.type]} /></span
        >
        {#if renaming?.id === id}
          <input
            class="layer-name-input"
            aria-label={t('layers.name')}
            bind:value={renaming.value}
            onclick={(event) => event.stopPropagation()}
            onblur={commitRename}
            onkeydown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur()
              if (event.key === 'Escape') renaming = null
            }}
            {@attach (input) => input.focus()}
          />
        {:else}
          <!-- Foreign layers show the preserved tag so they stay identifiable. -->
          <span class="layer-name" title={node.type === 'foreign' ? node.tag : undefined}
            >{node.name}</span
          >
        {/if}
        {#if attachedBone}
          <span
            class="layer-bone"
            role="img"
            aria-label={t('bones.attachedTo', { name: attachedBone.name })}
            title={attachedBone.name}><Icon name="bone" /></span
          >
        {/if}
        <button
          class={['layer-toggle', node.visible && 'is-on']}
          type="button"
          aria-label={t(node.visible ? 'layers.hideNamed' : 'layers.showNamed', {
            name: node.name,
          })}
          title={t(node.visible ? 'layers.hide' : 'layers.show')}
          onclick={(event) => {
            event.stopPropagation()
            execute(
              SetNodePropsCommand([id], { visible: !node.visible }),
              node.visible ? 'Hide layer' : 'Show layer',
            )
          }}><Icon name={node.visible ? 'eye' : 'eyeOff'} /></button
        >
        <button
          class={['layer-toggle', node.locked && 'is-on']}
          type="button"
          aria-label={t(node.locked ? 'layers.unlockNamed' : 'layers.lockNamed', {
            name: node.name,
          })}
          title={t(node.locked ? 'layers.unlock' : 'layers.lock')}
          onclick={(event) => {
            event.stopPropagation()
            execute(
              SetNodePropsCommand([id], { locked: !node.locked }),
              node.locked ? 'Unlock layer' : 'Lock layer',
            )
          }}><Icon name={node.locked ? 'lock' : 'unlock'} /></button
        >
      </div>
      {#if node.type === 'group' && !isCollapsed}
        {@const nextAncestors = new Set(ancestors).add(id)}
        {#each [...node.children].reverse() as childId (childId)}
          {@render row(childId, depth + 1, nextAncestors)}
        {/each}
      {/if}
    </div>
  {/if}
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="layers-panel"
  ondragover={(event) => {
    if (event.target !== event.currentTarget || !draggedId) return
    event.preventDefault()
  }}
  ondrop={(event) => {
    if (event.target !== event.currentTarget || !draggedId) return
    event.preventDefault()
    editor.document.execute(ReorderCommand(draggedId, null, project.rootIds.length))
    draggedId = null
  }}
>
  <div class="layers-heading">
    <span>{t('layers.rootCount', { count: project.rootIds.length })}</span>
    <span>{t('layers.orderHint')}</span>
  </div>
  <div class="layers-tree" role="tree" aria-label={t('layers.documentLayers')}>
    {#each [...project.rootIds].reverse() as id (id)}
      {@render row(id, 0, new Set())}
    {/each}
  </div>
  {#if project.rootIds.length === 0}
    <div class="empty-panel">
      <p>{t('layers.noLayers')}</p>
      <span>{t('layers.noLayersHint')}</span>
    </div>
  {/if}
  {#if contextMenu && contextNode}
    <!-- svelte-ignore a11y_interactive_supports_focus -->
    <div
      class="layer-context-menu"
      role="menu"
      style:left="{contextMenu.x}px"
      style:top="{contextMenu.y}px"
      oncontextmenu={(event) => event.preventDefault()}
      bind:this={contextMenuElement}
    >
      <button
        type="button"
        role="menuitem"
        onclick={() => runFromMenu(() => duplicateSelection(editor))}
        >{t('menu.edit.duplicate')}</button
      >
      <button
        class="is-danger"
        type="button"
        role="menuitem"
        onclick={() => runFromMenu(() => deleteSelection(editor))}>{t('menu.edit.delete')}</button
      >
      <div role="separator"></div>
      <button
        type="button"
        role="menuitem"
        onclick={() => runFromMenu(() => groupSelection(editor))}>{t('menu.edit.group')}</button
      >
      <button
        type="button"
        role="menuitem"
        disabled={contextNode.type !== 'group' &&
          !selectedIds.some((id) => project.nodes[id]?.type === 'group')}
        onclick={() => runFromMenu(() => ungroupSelection(editor))}>{t('menu.edit.ungroup')}</button
      >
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
                onclick={() => runFromMenu(() => setNodesBone(editor, selectedIds, entry.bone.id))}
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
        onclick={() => runFromMenu(() => setNodesBone(editor, selectedIds, null))}
        >{t('bones.detach')}</button
      >
    </div>
  {/if}
</div>
