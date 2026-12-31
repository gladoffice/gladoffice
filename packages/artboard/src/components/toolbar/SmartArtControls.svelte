<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The SmartArt node panel (docs/spec/smartart.md, Node panel): with a diagram group or one
     of its children selected, the node acted on is the selected child's, else the last. The
     panel itself is the one Docs shows (@gladoffice/ui DiagramNodePanel). -->
<script lang="ts">
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import DiagramNodePanel from '@gladoffice/ui/svelte/DiagramNodePanel.svelte'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import IconBtn from '../ui/IconBtn.svelte'
  import { pickPicture } from '../picture'
  import { canApplyAction, isFlowchart, outlineText } from '@gladoffice/diagram-core'
  import { syncDiagramText } from '../../smartart/element'
  import DiagramOutlineDialog from './DiagramOutlineDialog.svelte'
  import { diagramOf } from '../../smartart/find'
  import { editSmartArt } from '../../smartart/panel'

  let { id }: { id: string } = $props()

  const hit = $derived(diagramOf(editor.page.elements, id))

  /** the diagram whose outline is open: the selection may change under the dialog */
  let outline = $state<{ id: string; text: string; flowchart: boolean } | null>(null)

  function choosePicture() {
    // the picker returns later: the picture goes to the node it was opened on
    const target = id
    pickPicture((picture) => editSmartArt(target, { picture }))
  }
</script>

{#if hit}
  <div class="smartart-controls" data-smartart-controls>
    <span class="label">{t('SmartArt')}</span>
    <DiagramNodePanel
      diagram={hit.group.diagram}
      nodeId={hit.nodeId}
      label={(english) => t(english)}
      onaction={(action) => editSmartArt(id, action)}
      onpicture={choosePicture}
      onoutline={() => {
        const { group } = hit
        outline = {
          id: group.id,
          text: outlineText(syncDiagramText(group)),
          flowchart: isFlowchart(group.diagram.layout),
        }
      }}
    >
      {#snippet button(b)}
        <IconBtn
          label={b.label}
          data-smartart-action={b.action}
          data-command="toolbar.context.smartart.{b.action}"
          disabled={b.disabled}
          onclick={b.run}
        >
          <Icon icon={b.icon} size={15} />
        </IconBtn>
      {/snippet}
    </DiagramNodePanel>
  </div>
{/if}

{#if outline}
  <DiagramOutlineDialog
    text={outline.text}
    flowchart={outline.flowchart}
    valid={(text) => !hit || canApplyAction(hit.group.diagram, hit.nodeId, { outline: text })}
    onClose={() => (outline = null)}
    onApply={(text) => editSmartArt(outline!.id, { outline: text })}
  />
{/if}

<style>
  .smartart-controls {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .label {
    font-size: 12px;
    color: var(--color-ink-400);
    margin-inline-end: 4px;
  }
</style>
