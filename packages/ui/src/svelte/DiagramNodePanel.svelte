<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The SmartArt node panel (docs/spec/smartart.md, Node panel; Editing in Docs): the node
     actions on `nodeId`, each enabled when diagram-core can apply it, the node picture and
     the layout. Slides and Docs draw the buttons their own way through `button`. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import {
    ArrowDown,
    ArrowLeft,
    ArrowRight,
    ArrowUp,
    ChevronsDownUp,
    ChevronsUpDown,
    CornerDownLeft,
    CornerDownRight,
    ImageOff,
    ImagePlus,
    ListTree,
    Plus,
    Trash2,
  } from 'lucide'
  import {
    canApplyAction,
    DIAGRAM_LAYOUT_NAMES,
    DIAGRAM_LAYOUTS,
    growsLeft,
    isFlowchart,
    isGraphLayout,
    type Diagram,
    type DiagramAction,
    type DiagramLayout,
    type NodeKind,
  } from '@gladoffice/diagram-core'
  import Select from './Select.svelte'

  type NodeButton = {
    /** `data-smartart-action`: an action's name, `picture`, `removePicture` or `outline` */
    action: string
    label: string
    icon: typeof Plus
    disabled: boolean
    run: () => void
  }

  let {
    diagram,
    nodeId,
    label,
    onaction,
    onpicture,
    onoutline,
    button,
  }: {
    diagram: Diagram
    nodeId: string
    label: (english: string) => string
    onaction: (action: DiagramAction) => void
    /** Choose picture…: the host picks one and sends `{ picture }`; absent, no picture buttons */
    onpicture?: () => void
    /** Outline…, of a mind map or a flowchart: the host shows the text (docs/spec/diagrams.md) */
    onoutline?: () => void
    button: Snippet<[NodeButton]>
  } = $props()

  // the arrows point the way the node's branch runs, whatever the interface's language
  const rtl = $derived(growsLeft(diagram, nodeId))
  type Action = { action: DiagramAction & string; label: string; icon: typeof Plus }
  const ACTIONS = $derived<Action[]>([
    { action: 'add', label: 'Add', icon: Plus },
    { action: 'addChild', label: 'Add below', icon: rtl ? CornerDownLeft : CornerDownRight },
    { action: 'remove', label: 'Remove node', icon: Trash2 },
    { action: 'promote', label: 'Promote', icon: rtl ? ArrowRight : ArrowLeft },
    { action: 'demote', label: 'Demote', icon: rtl ? ArrowLeft : ArrowRight },
    { action: 'moveUp', label: 'Move up', icon: ArrowUp },
    { action: 'moveDown', label: 'Move down', icon: ArrowDown },
  ])

  const KINDS: { value: NodeKind; label: string }[] = [
    { value: 'step', label: 'Step' },
    { value: 'start', label: 'Start' },
    { value: 'decision', label: 'Decision' },
    { value: 'end', label: 'End' },
  ]

  const FOLDS: Action[] = [
    { action: 'collapse', label: 'Collapse branch', icon: ChevronsDownUp },
    { action: 'expand', label: 'Open branch', icon: ChevronsUpDown },
  ]

  const node = $derived(diagram.nodes.find((n) => n.id === nodeId))
  const buttons = $derived<NodeButton[]>([
    // of the two that fold a branch, the one there is something to do for
    ...[...ACTIONS, ...FOLDS.filter((f) => canApplyAction(diagram, nodeId, f.action))].map((a) => ({
      action: a.action,
      label: label(a.label),
      icon: a.icon,
      disabled: !canApplyAction(diagram, nodeId, a.action),
      run: () => onaction(a.action),
    })),
    ...(onpicture
      ? [
          {
            action: 'picture',
            label: label('Choose picture…'),
            icon: ImagePlus,
            disabled: !node,
            run: onpicture,
          },
        ]
      : []),
    ...(onpicture && node?.picture
      ? [
          {
            action: 'removePicture',
            label: label('Remove image'),
            icon: ImageOff,
            disabled: false,
            run: () => onaction({ picture: null }),
          },
        ]
      : []),
    ...(onoutline && isGraphLayout(diagram.layout)
      ? [
          {
            action: 'outline',
            label: label('Outline…'),
            icon: ListTree,
            disabled: false,
            run: onoutline,
          },
        ]
      : []),
  ])
</script>

{#each buttons as b (b.action)}{@render button(b)}{/each}
{#if isFlowchart(diagram.layout)}
  <Select
    label={label('Kind of step')}
    data-smartart-kind=""
    value={node?.kind ?? 'step'}
    options={KINDS.map((k) => ({ value: k.value, label: label(k.label) }))}
    onchange={(e) => onaction({ kind: e.currentTarget.value as NodeKind })}
  />
{/if}
<Select
  label={label('Layout')}
  data-smartart-layout=""
  value={diagram.layout}
  options={DIAGRAM_LAYOUTS.map((id) => ({ value: id, label: label(DIAGRAM_LAYOUT_NAMES[id]) }))}
  onchange={(e) => onaction({ layout: e.currentTarget.value as DiagramLayout })}
/>
