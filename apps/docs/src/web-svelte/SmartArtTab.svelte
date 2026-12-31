<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- SmartArt Design, the contextual tab of a selected SmartArt block (docs/spec/smartart.md,
     Editing in Docs): the node panel Slides shows (@gladoffice/ui DiagramNodePanel) on the
     node a click picked, else the last. -->
<script lang="ts">
  import type { Editor } from '@tiptap/core'
  import type { Lang } from '@gladoffice/i18n'
  import {
    canApplyAction,
    isFlowchart,
    outlineText,
    type DiagramAction,
    type DiagramLayout,
  } from '@gladoffice/diagram-core'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import { smartArtCommand } from '@gladoffice/docs-core/editor/smartart'
  import DiagramMermaid from '@gladoffice/ui/svelte/DiagramMermaid.svelte'
  import DiagramNodePanel from '@gladoffice/ui/svelte/DiagramNodePanel.svelte'
  import LucideIcon from '@gladoffice/ui/svelte/Icon.svelte'
  import type { RibbonFormatState } from '../renderer/components/ribbon-format-state'
  import PromptModal from './PromptModal.svelte'
  import { smartArtLabel } from './smartart-labels'

  let props: {
    mainEditor: Editor
    canEdit: boolean
    lang: Lang
    formatState: RibbonFormatState
    onpicture?: (apply: (src: string) => void) => void
  } = $props()

  const t = (key: Parameters<typeof translate>[1]) => translate(props.lang, key)
  const hit = $derived(props.formatState.smartArt)

  /** the block whose outline is open; the ribbon's selection stays under the dialog */
  let outline = $state.raw<{ pos: number; text: string; layout: DiagramLayout } | null>(null)

  function run(action: DiagramAction) {
    if (props.canEdit) smartArtCommand(props.mainEditor, action)
  }
  /** the picture goes to the node it was chosen for, not to one selected in the meantime */
  function choosePicture(at: { pos: number; nodeId: string }) {
    const { pos, nodeId } = at
    props.onpicture?.((src) => {
      if (hit?.pos === pos && hit.nodeId === nodeId) run({ picture: src })
    })
  }
</script>

{#if hit}
  <div class="ribbon-group" data-smartart-controls>
    <div class="ribbon-group-items smartart-panel">
      <DiagramNodePanel
        diagram={hit.diagram}
        nodeId={hit.nodeId}
        label={smartArtLabel(t)}
        onaction={run}
        onoutline={() =>
          (outline = {
            pos: hit.pos,
            text: outlineText(hit.diagram),
            layout: hit.diagram.layout,
          })}
        onpicture={props.onpicture ? () => choosePicture(hit) : undefined}
      >
        {#snippet button(b)}
          <button
            class="rb-big"
            disabled={!props.canEdit || b.disabled}
            aria-label={b.label}
            data-tip={b.label}
            data-smartart-action={b.action}
            data-command="smartArt.{b.action}"
            onclick={b.run}
          >
            <span class="rb-big-icon"><LucideIcon icon={b.icon} size={22} strokeWidth={1.5} /></span
            ><span>{b.label}</span>
          </button>
        {/snippet}
      </DiagramNodePanel>
    </div>
    <div class="ribbon-group-label">{t('ribbonTabSmartArt')}</div>
  </div>
{/if}
{#if outline}
  <PromptModal
    lang={props.lang}
    title={t('ribbonSmartArtOutline')}
    initial={outline.text}
    inputLabel={t(
      isFlowchart(outline.layout) ? 'ribbonSmartArtOutlineFlow' : 'ribbonSmartArtOutlineMap',
    )}
    multiline
    rows={12}
    selectOnOpen={false}
    canSubmit={props.canEdit && hit?.pos === outline.pos}
    valid={(text) => !!hit && canApplyAction(hit.diagram, hit.nodeId, { outline: text })}
    onSubmit={(text) => run({ outline: text })}
    onClose={() => (outline = null)}
  >
    {#snippet below(text, valid)}
      <DiagramMermaid layout={outline!.layout} {text} {valid} label={smartArtLabel(t)} />
    {/snippet}
  </PromptModal>
{/if}

<style>
  .smartart-panel {
    align-items: center;
  }
</style>
