<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { getEditor } from '../../store/editor.svelte'
  import { on } from 'svelte/events'
  const editor = getEditor()
  const { t } = editor

  import Icon from '../Icon.svelte'

  let { onClose }: { onClose(): void } = $props()

  const SHORTCUTS = [
    ['shortcuts.keys.open', 'shortcuts.open'],
    ['shortcuts.keys.escape', 'shortcuts.escape'],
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
    ['shortcuts.keys.nudge', 'shortcuts.nudge'],
    ['shortcuts.keys.bringForward', 'shortcuts.bringForward'],
    ['shortcuts.keys.sendBackward', 'shortcuts.sendBackward'],
    ['shortcuts.keys.bringToFront', 'shortcuts.bringToFront'],
    ['shortcuts.keys.sendToBack', 'shortcuts.sendToBack'],
    ['shortcuts.keys.convertToPath', 'shortcuts.convertToPath'],
    ['shortcuts.keys.select', 'shortcuts.selectTool'],
    ['shortcuts.keys.node', 'shortcuts.nodeTool'],
    ['shortcuts.keys.insertAnchor', 'shortcuts.insertAnchor'],
    ['shortcuts.keys.deleteAnchors', 'shortcuts.deleteAnchors'],
    ['shortcuts.keys.nudgeAnchors', 'shortcuts.nudgeAnchors'],
    ['shortcuts.keys.selectAllAnchors', 'shortcuts.selectAllAnchors'],
    ['shortcuts.keys.freeHandle', 'shortcuts.freeHandle'],
    ['shortcuts.keys.rectangle', 'shortcuts.rectangleTool'],
    ['shortcuts.keys.ellipse', 'shortcuts.ellipseTool'],
    ['shortcuts.keys.line', 'shortcuts.lineTool'],
    ['shortcuts.keys.polygon', 'shortcuts.polygonTool'],
    ['shortcuts.keys.pen', 'shortcuts.penTool'],
    ['shortcuts.keys.text', 'shortcuts.textTool'],
    ['bones.toolKey', 'bones.toolShortcut'],
    ['shortcuts.keys.hand', 'shortcuts.handTool'],
    ['shortcuts.keys.toggleMode', 'shortcuts.toggleMode'],
    ['shortcuts.keys.playPause', 'shortcuts.playPause'],
    ['shortcuts.keys.previousFrame', 'shortcuts.previousFrame'],
    ['shortcuts.keys.nextFrame', 'shortcuts.nextFrame'],
    ['shortcuts.keys.start', 'shortcuts.start'],
    ['shortcuts.keys.end', 'shortcuts.end'],
    ['shortcuts.keys.finishPath', 'shortcuts.finishPath'],
    ['shortcuts.keys.removeLastPoint', 'shortcuts.removeLastPoint'],
    ['shortcuts.keys.panCanvas', 'shortcuts.panCanvas'],
    ['shortcuts.keys.constrain', 'shortcuts.constrain'],
    ['shortcuts.keys.toggleSelection', 'shortcuts.toggleSelection'],
    ['shortcuts.keys.zoom', 'shortcuts.zoom'],
    ['shortcuts.keys.zoomIn', 'shortcuts.zoomIn'],
    ['shortcuts.keys.zoomOut', 'shortcuts.zoomOut'],
    ['shortcuts.keys.zoomFit', 'shortcuts.zoomFit'],
    ['shortcuts.keys.zoomActual', 'shortcuts.zoomActual'],
    ['shortcuts.keys.wheelPan', 'shortcuts.wheelPan'],
    ['shortcuts.keys.horizontalScroll', 'shortcuts.horizontalScroll'],
    ['shortcuts.keys.bypassSnap', 'shortcuts.bypassSnap'],
  ] as const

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
    class="shortcuts-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="shortcuts-modal-title"
  >
    <header>
      <div>
        <h1 id="shortcuts-modal-title">{t('shortcuts.title')}</h1>
        <p>{t('shortcuts.description')}</p>
      </div>
      <button
        type="button"
        aria-label={t('shortcuts.close')}
        title={t('shortcuts.close')}
        onclick={onClose}
        {@attach (button) => button.focus()}><Icon name="close" /></button
      >
    </header>
    <div class="shortcuts-table-wrap">
      <table>
        <thead>
          <tr><th>{t('shortcuts.shortcut')}</th><th>{t('shortcuts.action')}</th></tr>
        </thead>
        <tbody>
          {#each SHORTCUTS as [shortcut, action] (shortcut)}
            <tr>
              <td><kbd>{t(shortcut)}</kbd></td>
              <td>{t(action)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>
</div>
