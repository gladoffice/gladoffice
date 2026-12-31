<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- What of the drawing a still export writes (docs/spec/svg-editor.md, Export of a part). -->
<script module lang="ts">
  export type ExportAreaChoice = 'drawing' | 'selection' | 'artboards'
</script>

<script lang="ts">
  import { getEditor } from '../../store/editor.svelte'
  import '../../i18n/en-late'

  let {
    area,
    choices,
    boards,
    empty,
    disabled,
    onChange,
  }: {
    area: ExportAreaChoice
    choices: readonly ExportAreaChoice[]
    /** how many artboards the drawing has */
    boards: number
    /** the chosen layers draw nothing */
    empty: boolean
    disabled: boolean
    onChange(next: ExportAreaChoice): void
  } = $props()

  const uid = $props.id()
  const { t } = getEditor()
  const HINTS = {
    selection: 'export.area.selectionHint',
    artboards: 'export.area.artboardsHint',
  } as const
</script>

<div class="export-video-field" role="radiogroup" aria-labelledby="{uid}-area">
  <span id="{uid}-area">{t('export.area')}</span>
  {#each choices as choice (choice)}
    <label class="export-loop-option export-text-option">
      <input
        type="radio"
        name="{uid}-area"
        value={choice}
        checked={area === choice}
        {disabled}
        onchange={() => onChange(choice)}
      />
      <span
        ><strong>{t(`export.area.${choice}`)}</strong>{#if choice !== 'drawing'}<small
            >{t(HINTS[choice], { count: boards })}</small
          >{/if}</span
      >
    </label>
  {/each}
  {#if empty}<p class="export-dialog-reason" role="status">{t('export.area.empty')}</p>{/if}
</div>
