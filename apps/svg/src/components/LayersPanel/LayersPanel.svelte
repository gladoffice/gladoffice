<!-- SPDX-License-Identifier: Apache-2.0 -->
<script module lang="ts">
  import { SvelteSet } from 'svelte/reactivity'

  import { findParentId } from '../../model/geometry'
  import type { NodeId, Project, SceneNode } from '../../model/types'
  import { forAll, SetNodePropsCommand } from '../../store/commands'
  import { ReorderCommand } from '../../store/structure-commands'
  import Icon, { NODE_ICONS } from '../Icon.svelte'
  import LayerContextMenu from './LayerContextMenu.svelte'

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
  import { isComposing } from '@gladoffice/ui/composing'
  import { keepFocus } from '@gladoffice/ui/keep-focus'
  import '../../i18n/en-late'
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
  let draggedId = $state<NodeId | null>(null)
  let dropTarget = $state<DropTarget | null>(null)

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
      execute(SetNodePropsCommand([renaming.id], forAll({ name: value })), 'Rename layer')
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
              if (isComposing(event)) return
              if (event.key === 'Enter') event.currentTarget.blur()
              if (event.key === 'Escape') renaming = null
            }}
            {@attach (input) => {
              // the old name is selected, so typing replaces it
              input.focus()
              input.select()
            }}
          />
        {:else}
          <!-- Foreign layers show the preserved tag so they stay identifiable. The name is the
               row's keyboard stop: Enter or Space selects (the row's click), F2 renames
               (docs/spec/accessibility.md, Keyboard). -->
          <button
            type="button"
            class="layer-name"
            title={node.type === 'foreign' ? node.tag : undefined}
            aria-pressed={selectedIds.includes(id)}
            onkeydown={(event) => {
              if (event.key === 'F2') {
                event.preventDefault()
                renaming = { id, value: node.name }
              }
            }}>{node.name}</button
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
              SetNodePropsCommand([id], forAll({ visible: !node.visible })),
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
              SetNodePropsCommand([id], forAll({ locked: !node.locked })),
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
  {@attach (list) =>
    keepFocus(
      list,
      list.closest('.gladoffice-svg')?.querySelector<HTMLElement>('.canvas-viewport') ?? undefined,
    )}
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
  {#if contextMenu}
    <LayerContextMenu
      {...contextMenu}
      onClose={() => {
        contextMenu = null
      }}
    />
  {/if}
</div>
