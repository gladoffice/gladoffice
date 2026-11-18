<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { getEditor } from '../../store/editor.svelte'
  import { on } from 'svelte/events'
  import { platformKeys } from '../../utils/platform-keys'
  const editor = getEditor()
  const { t } = editor


  let { onClose }: { onClose(): void } = $props()

  // grouped as the menus and the tool rail are (docs/spec/svg-editor.md, Shortcut labels)
  const GROUPS = [
    {
      labelKey: 'shortcuts.group.tools',
      rows: [
        ['shortcuts.keys.select', 'shortcuts.selectTool'],
        ['shortcuts.keys.node', 'shortcuts.nodeTool'],
        ['shortcuts.keys.rectangle', 'shortcuts.rectangleTool'],
        ['shortcuts.keys.ellipse', 'shortcuts.ellipseTool'],
        ['shortcuts.keys.line', 'shortcuts.lineTool'],
        ['shortcuts.keys.polygon', 'shortcuts.polygonTool'],
        ['shortcuts.keys.pen', 'shortcuts.penTool'],
        ['shortcuts.keys.text', 'shortcuts.textTool'],
        ['bones.toolKey', 'bones.toolShortcut'],
        ['shortcuts.keys.hand', 'shortcuts.handTool'],
      ],
    },
    {
      labelKey: 'shortcuts.group.edit',
      rows: [
        ['shortcuts.keys.undo', 'shortcuts.undo'],
        ['shortcuts.keys.redo', 'shortcuts.redo'],
        ['shortcuts.keys.redoY', 'shortcuts.redo'],
        ['shortcuts.keys.save', 'shortcuts.save'],
        ['shortcuts.keys.saveAs', 'shortcuts.saveAs'],
        ['shortcuts.keys.cut', 'shortcuts.cut'],
        ['shortcuts.keys.copy', 'shortcuts.copy'],
        ['shortcuts.keys.paste', 'shortcuts.paste'],
        ['shortcuts.keys.duplicate', 'shortcuts.duplicate'],
        ['shortcuts.keys.group', 'shortcuts.group'],
        ['shortcuts.keys.ungroup', 'shortcuts.ungroup'],
        ['shortcuts.keys.delete', 'shortcuts.delete'],
        ['shortcuts.keys.selectAll', 'shortcuts.selectAll'],
        ['shortcuts.keys.escape', 'shortcuts.escape'],
        ['shortcuts.keys.nudge', 'shortcuts.nudge'],
        ['shortcuts.keys.bringForward', 'shortcuts.bringForward'],
        ['shortcuts.keys.sendBackward', 'shortcuts.sendBackward'],
        ['shortcuts.keys.bringToFront', 'shortcuts.bringToFront'],
        ['shortcuts.keys.sendToBack', 'shortcuts.sendToBack'],
        ['shortcuts.keys.convertToPath', 'shortcuts.convertToPath'],
        ['shortcuts.keys.constrain', 'shortcuts.constrain'],
        ['shortcuts.keys.constrainMove', 'shortcuts.constrainMove'],
        ['shortcuts.keys.duplicateDrag', 'shortcuts.duplicateDrag'],
        ['shortcuts.keys.suspendSnap', 'shortcuts.suspendSnap'],
        ['shortcuts.keys.toggleSelection', 'shortcuts.toggleSelection'],
      ],
    },
    {
      labelKey: 'shortcuts.group.view',
      rows: [
        ['shortcuts.keys.toggleMode', 'shortcuts.toggleMode'],
        ['shortcuts.keys.zoomIn', 'shortcuts.zoomIn'],
        ['shortcuts.keys.zoomOut', 'shortcuts.zoomOut'],
        ['shortcuts.keys.zoomFit', 'shortcuts.zoomFit'],
        ['shortcuts.keys.zoomActual', 'shortcuts.zoomActual'],
        ['shortcuts.keys.zoom', 'shortcuts.zoom'],
        ['shortcuts.keys.wheelPan', 'shortcuts.wheelPan'],
        ['shortcuts.keys.panCanvas', 'shortcuts.panCanvas'],
        ['shortcuts.keys.open', 'shortcuts.open'],
      ],
    },
    {
      labelKey: 'shortcuts.group.timeline',
      rows: [
        ['shortcuts.keys.playPause', 'shortcuts.playPause'],
        ['shortcuts.keys.previousFrame', 'shortcuts.previousFrame'],
        ['shortcuts.keys.nextFrame', 'shortcuts.nextFrame'],
        ['shortcuts.keys.start', 'shortcuts.start'],
        ['shortcuts.keys.end', 'shortcuts.end'],
        ['shortcuts.keys.horizontalScroll', 'shortcuts.horizontalScroll'],
        ['shortcuts.keys.bypassSnap', 'shortcuts.bypassSnap'],
      ],
    },
    {
      labelKey: 'shortcuts.group.path',
      rows: [
        ['shortcuts.keys.finishPath', 'shortcuts.finishPath'],
        ['shortcuts.keys.removeLastPoint', 'shortcuts.removeLastPoint'],
        ['shortcuts.keys.insertAnchor', 'shortcuts.insertAnchor'],
        ['shortcuts.keys.deleteAnchors', 'shortcuts.deleteAnchors'],
        ['shortcuts.keys.nudgeAnchors', 'shortcuts.nudgeAnchors'],
        ['shortcuts.keys.selectAllAnchors', 'shortcuts.selectAllAnchors'],
        ['shortcuts.keys.freeHandle', 'shortcuts.freeHandle'],
      ],
    },
  ] as const
  const uid = $props.id()

  $effect(() =>
    on(window, 'keydown', (event) => {
      if (event.key === 'Escape') onClose()
    }),
  )
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="shortcuts-modal-backdrop"
  onmousedown={(event) => {
    if (event.target === event.currentTarget) onClose()
  }}
>
  <!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
  <section
    class="shortcuts-modal gladoffice-dialog"
    role="dialog"
    aria-modal="true"
    aria-labelledby="shortcuts-modal-title"
  >
    <header class="gladoffice-dialog-header">
      <div class="shortcuts-modal-heading">
        <h2 id="shortcuts-modal-title" class="gladoffice-dialog-title">{t('shortcuts.title')}</h2>
        <p>{t('shortcuts.description')}</p>
      </div>
      <button data-close
        type="button"
        class="gladoffice-dialog-close"
        aria-label={t('shortcuts.close')}
        title={t('shortcuts.close')}
        onclick={onClose}
        {@attach (button) => button.focus()}
      ></button>
    </header>
    <div class="shortcuts-table-wrap">
      {#each GROUPS as group, index (group.labelKey)}
        <h3 id="{uid}-group-{index}">{t(group.labelKey)}</h3>
        <table aria-labelledby="{uid}-group-{index}">
          <thead>
            <tr><th>{t('shortcuts.shortcut')}</th><th>{t('shortcuts.action')}</th></tr>
          </thead>
          <tbody>
            {#each group.rows as [shortcut, action] (shortcut)}
              <tr>
                <td><kbd>{platformKeys(t(shortcut))}</kbd></td>
                <td>{t(action)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      {/each}
    </div>
  </section>
</div>
