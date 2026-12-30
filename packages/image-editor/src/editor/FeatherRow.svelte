<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import '../late/words'
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte'
  import { feather as featherMask } from '../selection-shapes'
  import { captureSelection } from './commands'
  import { setSelection } from './select'
  import type { EditorState } from './state.svelte'

  /** Select › Feather: a row with its radius field, after the fills (Menus beside File) */
  let { ed, close }: { ed: EditorState; close: () => void } = $props()

  /**
   * the selection's edge softened by the radius, one step named Feather: the selection and
   * radius at the click, in the command's own turn (Busy)
   */
  function feather() {
    captureSelection(ed)
    const radius = ed.featherRadius
    const { selection, geometry, width, height } = ed.doc
    return ed.enqueue(() => {
      if (selection && ed.doc.geometry === geometry)
        setSelection(ed, featherMask(selection, width, height, radius), false, 'feather')
    })
  }
</script>

<div role="separator"></div>
<div class="pe-menu-feather">
  <button
    type="button"
    role="menuitem"
    disabled={!ed.hasSelection}
    data-command="image.select.feather"
    onclick={() => {
      close()
      feather()
    }}><span class="gladoffice-menu-label">{ed.t('feather')}</span></button
  >
  <UnitField
    unit="px"
    min={1}
    max={200}
    value={ed.featherRadius}
    oninput={(n) => (ed.featherRadius = n)}
    onCommit={(n) => n !== null && (ed.featherRadius = n)}
    class="pe-number"
    label={ed.t('feather')}
  />
</div>

<style>
  /* the Feather row: the shared row's look for its button, with the radius field at its end */
  .pe-menu-feather {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }
  .pe-menu-feather > button {
    flex: 1;
    display: flex;
    align-items: center;
    margin: 0;
    padding: 7px 10px;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: start;
  }
  .pe-menu-feather > button:is(:hover, :focus-visible):not(:disabled) {
    background: var(--hover);
    outline: none;
  }
  @media (pointer: coarse) {
    .pe-menu-feather > button {
      min-height: 44px;
    }
  }
</style>
