<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import UnitBox from '@gladoffice/ui/svelte/UnitBox.svelte'
  import { t } from '../../i18n'
  import type { Model3dElement } from '../../types'
  import { editor } from '../../store/editorStore.svelte'
  import { typedUnit } from '../ui/typed-unit'

  /**
   * A 3D clip's Turn speed (docs/spec/video.md, 12; owner decision 2026-11-12): the
   * element's `turn` in degrees a second, through the AI's own op (`setModel3dCamera`,
   * loaded when the value changes), one undo step a change. Loaded only in a video.
   */
  let { el }: { el: Model3dElement } = $props()

  const set = async (input: HTMLInputElement) => {
    const turn = Number(input.value)
    // within ±360 as core's `clampTurn`; the op removes a turn of 0
    const clamped = Number.isFinite(turn) ? Math.min(360, Math.max(-360, turn)) : (el.turn ?? 0)
    // the field shows what is kept, also when the clamped value is the one already set
    input.value = String(clamped)
    if (!Number.isFinite(turn)) return
    const { applyModel3dOp } = await import('../../agent/model3d-ops')
    editor.mapDocument((d) => {
      applyModel3dOp(d, { op: 'setModel3dCamera', id: el.id, turn: clamped })
    })
  }
</script>

<label class="turn-field">
  <!-- a long translation is cut as the toolbar cuts long text, the whole of it in the tip -->
  <span class="turn-label" title={t('Turn speed')}>{t('Turn speed')}</span>
  <UnitBox unit="°/s">
    {#snippet children(unitId)}
      <input
        type="text"
        inputmode="decimal"
        {@attach typedUnit('°/s')}
        min="-360"
        max="360"
        step="5"
        value={el.turn ?? 0}
        class="turn-input artboard-number"
        data-model3d-turn-speed
        aria-describedby={unitId}
        onchange={(e) => void set(e.currentTarget)}
      />
    {/snippet}
  </UnitBox>
</label>

<style>
  .turn-field {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-700);
  }

  .turn-label {
    max-width: 10rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--color-ink-500);
  }

  .turn-input {
    width: 4.75rem;
  }

  /* 28 px high, as the clip fields */
  input {
    height: 28px;
  }
</style>
